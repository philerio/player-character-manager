import type { ApiFailure } from "../shared/apiContracts";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
    public code?: ApiFailure["code"],
  ) {
    super(message);
  }
}
