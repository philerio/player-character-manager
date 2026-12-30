import {
  versionHeader,
  actionHeader,
  apiVersion,
  isApiAction,
  operations,
} from "../../shared/apiContracts";
import {
  diagnosticsScope,
  reportDataIssue,
  resolveDataIssues,
} from "./dataDiagnostics";
import { AppError, serverError } from "./errors";
import { observeCampaignTime } from "./campaignClock";
import { normalizeSheetResponse, validateResponse } from "./validation";
const reads = new Map<
  string,
  {
    promise: Promise<Response>;
    controller: AbortController;
    characterId: string;
  }
>();
export function cancelCharacterReads(characterId: string) {
  for (const request of reads.values())
    if (request.characterId === characterId) request.controller.abort();
}
export function cancelAllReads() {
  for (const request of reads.values()) request.controller.abort();
}

/** Only GETs deduplicate and retry once. POST also carries read-only queries. */
export function requestCampaign(
  url: string,
  options: RequestInit | undefined,
  send: (url: string, options?: RequestInit) => Promise<Response>,
) {
  const parsed = new URL(url);
  const post = (options?.method || "GET").toUpperCase() !== "GET";
  const body =
    post && typeof options?.body === "string" ? JSON.parse(options.body) : {};
  const action = post
    ? String(body.action || "")
    : parsed.searchParams.get("action") || "bootstrap";
  const characterId = String(
    body.characterId || parsed.searchParams.get("characterId") || "",
  );
  const requestHeaders = new Headers(options?.headers);
  const bearer = requestHeaders.get("Authorization") ?? "";
  const scope = diagnosticsScope(
    String(
      body.sessionToken ||
        (/^Bearer ([^\s]+)$/i.exec(bearer.trim())?.[1] ?? ""),
    ),
  );
  const keyUrl = new URL(url);
  keyUrl.searchParams.delete("_");
  const version = requestHeaders.get(versionHeader);
  const key = (version ?? "legacy") + " " + bearer + " " + keyUrl.toString();
  const changesState =
    post &&
    (!isApiAction(action) ||
      operations[action].effect === "command" ||
      (action === "finance.history" && !version));
  if (!post && reads.get(key)?.controller.signal.aborted) reads.delete(key);
  if (!post && reads.has(key))
    return reads.get(key)!.promise.then((response) => response.clone());
  const controller = new AbortController();
  const execute = async () => {
    for (let attempt = 0; ; attempt++) {
      let timedOut = false;
      const attemptController = new AbortController();
      const cancel = () => attemptController.abort();
      controller.signal.addEventListener("abort", cancel, { once: true });
      if (controller.signal.aborted) cancel();
      const timer = setTimeout(() => {
        timedOut = true;
        attemptController.abort();
      }, 20_000);
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine)
          throw new AppError(
            "offline",
            "You are offline. Local edits are kept until the connection returns.",
            true,
          );
        const response = await send(url, {
          ...options,
          signal: attemptController.signal,
        });
        if (!response.ok) {
          const failure: unknown = await response
            .clone()
            .json()
            .catch(() => null);
          const details = failure && typeof failure === "object" ? failure : {};
          const message =
            "error" in details && typeof details.error === "string"
              ? details.error
              : "";
          const rawId =
            ("requestId" in details && details.requestId) ||
            response.headers.get("X-Request-ID");
          const requestId =
            typeof rawId === "string" && /^[a-f0-9-]{36}$/i.test(rawId)
              ? rawId
              : undefined;
          let error: AppError;
          if (
            response.status === 400 &&
            "code" in details &&
            details.code === "unsupported_version"
          )
            error = new AppError(
              "unsupported",
              "The app and campaign API versions differ. Reload before trying again.",
            );
          else if (response.status === 401)
            error = serverError("session expired");
          else if (response.status === 403)
            error = serverError("permission denied");
          else if (response.status === 404)
            error = new AppError(
              "not-found",
              message || "The requested campaign data was not found.",
            );
          else if (response.status === 409)
            error =
              (action.startsWith("world.transport") ||
                action.startsWith("business.") ||
                action.startsWith("finance.") ||
                action.startsWith("adventure.") ||
                (action === "chat.send" &&
                  body.thread?.startsWith("adventure:")) ||
                action.startsWith("mail.") ||
                action.startsWith("rulings.") ||
                action.startsWith("drafts.") ||
                action.startsWith("dates.") ||
                action.startsWith("chronicle.") ||
                action === "character.register") &&
              message
                ? new AppError("conflict", message)
                : serverError("conflict");
          else if ([400, 405, 413, 422].includes(response.status))
            error = new AppError(
              "rejected",
              message ||
                "The campaign rejected this request. Check the entered values and try again.",
            );
          else if (response.status === 429) {
            error = new AppError(
              "rate-limit",
              message || "Too many requests. Wait before trying again.",
            );
            const retryAfter = response.headers.get("Retry-After");
            if (retryAfter) {
              const seconds = /^\d+$/.test(retryAfter)
                ? Number(retryAfter)
                : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
              if (Number.isFinite(seconds))
                error.retryAfterSeconds = Math.max(0, seconds);
            }
          } else if (response.status === 503)
            error = new AppError(
              "server",
              message ||
                "The campaign service is temporarily unavailable. Your working copy was kept.",
              !post,
            );
          else if (response.status === 501)
            error = new AppError(
              "unsupported",
              message ||
                "This operation is not available on the selected campaign service yet.",
            );
          else
            error = new AppError(
              "server",
              `The campaign service returned an error (${response.status}). Your working copy has been kept.${requestId ? ` Reference: ${requestId}.` : ""}`,
              !post && response.status >= 500,
            );
          error.requestId = requestId;
          throw error;
        }
        // An older service can omit both headers. Never acknowledge a
        // different version or operation as a successful save.
        const receivedVersion = response.headers.get(versionHeader);
        const receivedAction = response.headers.get(actionHeader);
        if (
          (receivedVersion !== null && receivedVersion !== apiVersion) ||
          (receivedAction !== null && receivedAction !== action) ||
          (version !== null &&
            receivedVersion !== null &&
            receivedAction === null)
        )
          throw new AppError(
            "validation",
            "The campaign returned a different operation or API version. Check the saved data before retrying.",
          );
        let data: any;
        try {
          data = await response.clone().json();
        } catch {
          throw new AppError(
            "validation",
            "The campaign returned an unreadable response. Your working copy has been kept.",
            false,
            {
              path: "response",
              expected: "a JSON response",
              received: "unreadable response",
            },
          );
        }
        const normalized = normalizeSheetResponse(data);
        if (data.ok && action.startsWith("chronicle.")) {
          const { validateChronicle } = await import("./chronicleValidation");
          validateChronicle(action, data, body);
        }
        validateResponse(action, data, characterId || undefined, body);
        if (data.ok && action.startsWith("drafts.")) {
          const { validateDraftResponse } = await import("./draftValidation");
          validateDraftResponse(action, data, body);
        }
        if (data.ok && action.startsWith("mail.") && action !== "mail.counts") {
          const { validateMail } = await import("./mailValidation");
          validateMail(action, data, body);
        }
        if (data.ok && action.startsWith("rulings.")) {
          const { validateRuling } = await import("./rulingValidation");
          validateRuling(action, data, body);
        }
        if (
          data.ok &&
          (action.startsWith("dates.") || action.startsWith("events."))
        ) {
          const { validateDates } = await import("./dateValidation");
          validateDates(action, data, body);
        }
        if (!data.ok)
          throw serverError(
            String(
              data.error || "The campaign could not complete the request.",
            ),
          );
        if (controller.signal.aborted)
          throw new AppError("cancelled", "This request was superseded.");
        observeCampaignTime(
          response.headers.get("X-Campaign-Time"),
          action === "bootstrap" ? data.campaignTimeZone : undefined,
        );
        resolveDataIssues(scope, action, characterId);
        if (normalized) {
          const headers = new Headers(response.headers);
          headers.delete("Content-Length");
          headers.delete("Content-Encoding");
          headers.set("Content-Type", "application/json");
          return new Response(JSON.stringify(data), {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        }
        return response;
      } catch (reason) {
        const error =
          reason instanceof AppError
            ? reason
            : controller.signal.aborted
              ? new AppError("cancelled", "This request was superseded.")
              : changesState
                ? new AppError(
                    "uncertain",
                    "The campaign may have received this change, but confirmation was lost. Your draft is kept. Check the campaign copy before retrying to avoid duplicates.",
                  )
                : timedOut
                  ? new AppError(
                      "timeout",
                      "The campaign took too long to respond. Your saved data is still available.",
                      true,
                    )
                  : new AppError(
                      "offline",
                      "Could not reach the campaign. Showing the saved working copy; retry when connected.",
                      true,
                    );
        if (
          !controller.signal.aborted &&
          error.code === "validation" &&
          error.dataIssue
        )
          reportDataIssue(scope, action, characterId, error.dataIssue);
        if (
          post ||
          attempt >= 1 ||
          !error.retryable ||
          controller.signal.aborted ||
          (typeof navigator !== "undefined" && !navigator.onLine)
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      } finally {
        clearTimeout(timer);
        controller.signal.removeEventListener("abort", cancel);
      }
    }
  };
  const promise = execute().finally(() => {
    if (reads.get(key)?.controller === controller) reads.delete(key);
  });
  if (!post) reads.set(key, { promise, controller, characterId });
  return promise.then((response) => response.clone());
}
