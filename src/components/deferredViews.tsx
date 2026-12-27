import { useEffect, useState, type ComponentType } from "react";

/** One download per feature, including its dialogs. A failed download can be
 * retried in place without remounting the controller or any open sibling form. */
export function deferredViews<M>(label: string, load: () => Promise<M>) {
  let loaded: M | undefined;
  let pending: Promise<void> | undefined;
  function start() {
    return (pending ??= load().then(
      (module) => {
        loaded = module;
      },
      (error) => {
        pending = undefined;
        if (import.meta.env.DEV && !import.meta.env.TEST) {
          console.error(`Could not load ${label}`, error);
        }
        throw error;
      },
    ));
  }

  function view<P extends object>(
    select: (module: M) => ComponentType<P>,
    close?: (props: P) => void,
  ) {
    return function DeferredView(props: P) {
      const [attempt, retry] = useState(0);
      const [state, setState] = useState(loaded ? "ready" : "loading");
      useEffect(() => {
        if (loaded) {
          setState("ready");
          return;
        }
        let active = true;
        void start().then(
          () => {
            if (active) setState("ready");
          },
          () => {
            if (active) setState("failed");
          },
        );
        return () => {
          active = false;
        };
      }, [attempt]);
      if (loaded) {
        const View = select(loaded);
        return <View {...props} />;
      }
      const feedback =
        state === "failed" ? (
          <div role="alert" className="data-error-note">
            Could not download {label}. Check your connection and try again.
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                setState("loading");
                retry((n) => n + 1);
              }}
            >
              Retry loading {label}
            </button>
          </div>
        ) : (
          <p role="status" className="data-refresh-note">
            Loading {label}…
          </p>
        );
      if (!close) return feedback;
      return (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={label}
          >
            {feedback}
            <button type="button" onClick={() => close(props)}>
              Close
            </button>
          </div>
        </div>
      );
    };
  }
  return {
    view,
    preload: () => {
      void start().catch(() => {});
    },
  };
}
