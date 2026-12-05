import { describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createRequester,
  orNull,
  type Transport,
} from "@/lib/api/http";

function respondWith(response: Response) {
  const transport = vi.fn<Transport>(async () => response);
  return { transport, api: createRequester(transport) };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("createRequester", () => {
  it("revives dates in the response body", async () => {
    const { api } = respondWith(
      json({ createdAt: "2026-03-01T12:00:00.000Z", content: "hi" }),
    );

    const result = await api.get<{ createdAt: Date; content: string }>("/x");

    expect(result.createdAt).toBeInstanceOf(Date);
    expect(result.content).toBe("hi");
  });

  it("puts query parameters on the path and drops empty ones", async () => {
    const { api, transport } = respondWith(json([]));

    await api.get("/api/groups/g/posts", { cursor: undefined, limit: 10, q: "" });

    expect(transport).toHaveBeenCalledWith("/api/groups/g/posts?limit=10", {
      method: "GET",
    });
  });

  it("sends an object as JSON", async () => {
    const { api, transport } = respondWith(json({ ok: true }));

    await api.send("PUT", "/api/me/handle", { handle: "ada" });

    const [, init] = transport.mock.calls[0];
    expect(init.body).toBe(JSON.stringify({ handle: "ada" }));
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
  });

  /* The browser has to write the multipart boundary into Content-Type itself,
     so setting the header by hand would break every upload. */
  it("sends FormData as-is, without a Content-Type", async () => {
    const { api, transport } = respondWith(json({ id: "1" }));
    const form = new FormData();
    form.set("content", "hello");

    await api.send("POST", "/api/groups/g/posts", form);

    const [, init] = transport.mock.calls[0];
    expect(init.body).toBe(form);
    expect(init.headers).toBeUndefined();
  });

  it("resolves an empty 204 to undefined", async () => {
    const { api } = respondWith(new Response(null, { status: 204 }));

    await expect(api.send("POST", "/api/groups/g/join")).resolves.toBeUndefined();
  });

  /* The server actions surfaced their thrown message; the API keeps that by
     sending it as `error`, which comes back as the Error's message. */
  it("throws the API's error message with its status", async () => {
    const { api } = respondWith(json({ error: "Not a member" }, 403));

    const failure = (await api.get("/x").catch((e) => e)) as ApiError;

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure.message).toBe("Not a member");
    expect(failure.status).toBe(403);
  });

  it("still throws when an error response isn't JSON", async () => {
    const { api } = respondWith(new Response("Bad gateway", { status: 502 }));

    await expect(api.get("/x")).rejects.toMatchObject({ status: 502 });
  });
});

describe("orNull", () => {
  it("turns a 404 into null", async () => {
    await expect(
      orNull(Promise.reject(new ApiError("Group not found", 404))),
    ).resolves.toBeNull();
  });

  it("lets other failures through", async () => {
    await expect(
      orNull(Promise.reject(new ApiError("Internal server error", 500))),
    ).rejects.toMatchObject({ status: 500 });
  });
});
