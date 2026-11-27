type ApiErrorPayload = { code?: string; message?: string };

const API = "/api";

export class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message || `Request failed (${status})`);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = payload.code;
  }
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    ...init,
  });
  const isJson = response.headers
    .get("content-type")
    ?.includes("application/json");
  const payload = (
    isJson
      ? await response.json().catch(() => ({}))
      : response.status === 404
        ? {
            message:
              "The server does not recognize this route. Restart Flask from the thesis project folder, then reload the page.",
          }
        : {}
  ) as T & ApiErrorPayload;
  if (!response.ok) throw new ApiRequestError(response.status, payload);
  return payload;
}
