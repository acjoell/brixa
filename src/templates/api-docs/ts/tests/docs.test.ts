import { afterEach, describe, it, expect, vi } from "vitest";
import type { AddressInfo } from "node:net";
import express from "express";
import { openapiSpec, setupApiDocs } from "../src/docs/swagger.js";

type Router = {
  router?: Router;
  stack?: Array<{
    route?: { path: unknown; methods: Record<string, boolean> };
    handle: { stack?: unknown; name: string };
  }>;
};

// Express 5 compila los prefijos. Observar use antes de cargar app evita inferirlos de matchers.
function observeRoutes() {
  const applications = vi.spyOn(express.application, "use");
  const routers = vi.spyOn(express.Router.prototype, "use");

  function pathOf(prefix: string, path: unknown) {
    if (typeof path !== "string" || !/^\/(?:[\w./-]|:[A-Za-z_]\w*)*$/.test(path))
      throw new Error("Ruta o montaje no comprobable en OpenAPI: " + String(path));
    return ((prefix + path).replace(/\/+$/, "") || "/").replace(/:(\w+)/g, "{$1}");
  }

  function visit(node: Router, prefix: string, parents: Router[]): string[] {
    if (parents.includes(node)) throw new Error("Montaje circular de routers");
    const stack = (node.router ?? node).stack;
    if (!stack) throw new Error("Router Express no inspeccionable");
    const routes: string[] = [];
    for (const { route } of stack) {
      if (!route) continue;
      const path = pathOf(prefix, route.path);
      for (const method of Object.keys(route.methods)) {
        if (path !== "/docs" || method !== "get") routes.push(method + " " + path);
      }
    }
    const { contexts, calls } = node.router ? applications.mock : routers.mock;
    let mounts = 0;
    calls.forEach((args: unknown[], index: number) => {
      if (contexts[index] !== node) return;
      const [first] = args;
      const implicit =
        typeof first === "function" ||
        (Array.isArray(first) && typeof first.flat(Infinity)[0] === "function");
      for (const handler of (implicit ? args : args.slice(1)).flat(Infinity)) {
        if (typeof handler !== "function" || !("stack" in handler || "mountpath" in handler))
          continue;
        mounts++;
        const base = implicit ? prefix : pathOf(prefix, first);
        routes.push(...visit(handler as Router, base === "/" ? "" : base, [...parents, node]));
      }
    });
    const mounted = stack.filter(({ handle }) => handle.stack || handle.name === "mounted_app");
    if (mounted.length !== mounts) throw new Error("Montaje Express sin prefijo verificable");
    return routes;
  }

  return (app: express.Express, paths: typeof openapiSpec.paths) => {
    const registered = visit(app as unknown as Router, "", []);
    expect(registered.length).toBeGreaterThan(0);
    return registered.filter((route) => {
      const [method, path] = route.split(" ");
      return !paths[path]?.[method];
    });
  };
}

describe("Documentación de API", () => {
  afterEach(() => vi.restoreAllMocks());

  it("las rutas registradas en Express coinciden con las documentadas en la especificación", async () => {
    const missing = observeRoutes();
    const { app } = await import("../src/app.js");
    expect(missing(app, openapiSpec.paths)).toEqual([]);
  });

  it("comprueba prefijos, subrouters, parámetros y métodos", () => {
    const missing = observeRoutes();
    const app = express();
    const api = express.Router();
    const items = express.Router();
    app.get("/health", (_req, res) => res.end());
    app.use("/api", api);
    api.use("/items", items);
    items.patch("/:id", (_req, res) => res.end());
    const paths = { "/health": { get: {} } };
    const path = "/api/items/{id}";
    expect(missing(app, paths)).toEqual(["patch " + path]);
    expect(missing(app, { ...paths, [path]: { get: {} } })).toEqual(["patch " + path]);
    expect(missing(app, { ...paths, [path]: { patch: {} } })).toEqual([]);
    app.use(/^\/dynamic/, items);
    expect(() => missing(app, paths)).toThrow("no comprobable");
  });

  it("con ENABLE_API_DOCS=false devuelve 404 en /docs y /docs/", async () => {
    const prevEnv = process.env.ENABLE_API_DOCS;
    process.env.ENABLE_API_DOCS = "false";
    const testApp = express();
    testApp.get("/health", (_req, res) => {
      res.status(200).json({ status: "ok" });
    });
    setupApiDocs(testApp);
    const testServer = testApp.listen(0);
    const port = (testServer.address() as AddressInfo).port;

    try {
      for (const path of ["/docs", "/docs/", "/docs/swagger-ui.css", "/docs/swagger-ui-init.js"]) {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual" });
        expect(response.status).toBe(404);
      }
    } finally {
      if (prevEnv !== undefined) {
        process.env.ENABLE_API_DOCS = prevEnv;
      } else {
        delete process.env.ENABLE_API_DOCS;
      }
      await new Promise<void>((resolve) => testServer.close(() => resolve()));
    }
  });

  it("con ENABLE_API_DOCS=true: /docs devuelve 301 con Location docs/ y /docs/ devuelve 200 directo sin redirección", async () => {
    const prevEnv = process.env.ENABLE_API_DOCS;
    process.env.ENABLE_API_DOCS = "true";
    const testApp = express();
    testApp.get("/health", (_req, res) => {
      res.status(200).json({ status: "ok" });
    });
    setupApiDocs(testApp);
    const testServer = testApp.listen(0);
    const port = (testServer.address() as AddressInfo).port;

    try {
      const resRedirect = await fetch(`http://127.0.0.1:${port}/docs`, { redirect: "manual" });
      expect(resRedirect.status).toBe(301);
      expect(resRedirect.headers.get("location")).toBe("docs/");

      const resDocsSlash = await fetch(`http://127.0.0.1:${port}/docs/`, { redirect: "manual" });
      expect(resDocsSlash.status).toBe(200);
      expect(resDocsSlash.headers.get("location")).toBeNull();
      expect(resDocsSlash.headers.get("content-security-policy")).toBe(
        "default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data:;connect-src 'self';font-src 'self' data:;base-uri 'self';form-action 'self';frame-ancestors 'none'",
      );
      expect(resDocsSlash.headers.get("content-security-policy")).not.toContain(
        "upgrade-insecure-requests",
      );
      expect(resDocsSlash.headers.get("strict-transport-security")).toBeNull();
      expect(await resDocsSlash.text()).toContain("swagger-ui");

      const resInitJs = await fetch(`http://127.0.0.1:${port}/docs/swagger-ui-init.js`);
      expect(resInitJs.status).toBe(200);
      expect(await resInitJs.text()).toContain('"validatorUrl": null');
    } finally {
      if (prevEnv !== undefined) {
        process.env.ENABLE_API_DOCS = prevEnv;
      } else {
        delete process.env.ENABLE_API_DOCS;
      }
      await new Promise<void>((resolve) => testServer.close(() => resolve()));
    }
  });

  it("validateApiDocsEnv acepta undefined, 'true' y 'false', y rechaza valores inválidos sin exponerlos", async () => {
    const { validateApiDocsEnv } = await import("../src/docs/validate-env.js");

    expect(() => validateApiDocsEnv(undefined)).not.toThrow();
    expect(() => validateApiDocsEnv("true")).not.toThrow();
    expect(() => validateApiDocsEnv("false")).not.toThrow();

    const secretVal = "supersecret123";
    let thrown: Error | undefined;
    try {
      validateApiDocsEnv(secretVal);
    } catch (e) {
      thrown = e as Error;
    }

    expect(thrown).toBeDefined();
    expect(thrown?.message).toContain("ENABLE_API_DOCS");
    expect(thrown?.message).not.toContain(secretVal);
  });
});
