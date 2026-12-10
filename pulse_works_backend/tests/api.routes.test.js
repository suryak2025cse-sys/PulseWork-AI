import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import express from "express";
import cookieParser from "cookie-parser";

const compareMock = jest.fn();
const hashMock = jest.fn();
const signMock = jest.fn();
const verifyMock = jest.fn();

const UserMock = {
  findOne: jest.fn(),
  findById: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
  findByIdAndUpdate: jest.fn(),
};

const TaskMock = {
  find: jest.fn(),
  findById: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
  findByIdAndDelete: jest.fn(),
};

jest.unstable_mockModule("bcryptjs", () => ({
  default: {
    compare: compareMock,
    hash: hashMock,
  },
}));

jest.unstable_mockModule("jsonwebtoken", () => ({
  default: {
    sign: signMock,
    verify: verifyMock,
  },
}));

jest.unstable_mockModule("../src/models/User.js", () => ({
  default: UserMock,
}));

jest.unstable_mockModule("../src/models/Task.js", () => ({
  default: TaskMock,
}));

const { default: authRoutes } = await import("../src/routes/auth.js");
const { default: userRoutes } = await import("../src/routes/users.js");
const { default: taskRoutes } = await import("../src/routes/tasks.js");

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.get("/api/health", (req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/tasks", taskRoutes);
  return app;
}

function invokeApp(app, { method = "GET", url, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.url = url;
    req.method = method;
    req.headers = {
      ...(payload
        ? {
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(payload)),
          }
        : {}),
      ...Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    };
    req.connection = {};
    req.socket = {};

    const res = new EventEmitter();
    const responseHeaders = new Map();
    const chunks = [];
    res.statusCode = 200;
    res.locals = {};
    res.headersSent = false;

    res.setHeader = (name, value) => {
      responseHeaders.set(name.toLowerCase(), value);
    };
    res.getHeader = (name) => responseHeaders.get(name.toLowerCase());
    res.getHeaders = () => Object.fromEntries(responseHeaders.entries());
    res.hasHeader = (name) => responseHeaders.has(name.toLowerCase());
    res.removeHeader = (name) => responseHeaders.delete(name.toLowerCase());
    res.writeHead = (statusCode, hdrs) => {
      res.statusCode = statusCode;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          res.setHeader(k, v);
        }
      }
      res.headersSent = true;
      return res;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      res.headersSent = true;
      const raw = Buffer.concat(chunks).toString("utf8");
      let json = null;
      try {
        json = raw ? JSON.parse(raw) : null;
      } catch {
        json = null;
      }
      resolve({
        status: res.statusCode,
        headers: responseHeaders,
        text: raw,
        body: json,
      });
    };

    app.handle(req, res, (err) => {
      if (err) return reject(err);
      res.statusCode = 404;
      res.end();
    });
  });
}

function mockAuthUser(user) {
  verifyMock.mockReturnValue({ id: user._id });
  UserMock.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue(user),
  });
}

describe("API routes integration", () => {
  let app;

  beforeEach(() => {
    process.env.JWT_SECRET = "integration-secret";
    jest.clearAllMocks();
    app = createTestApp();
  });

  test("GET /api/health returns ok: true", async () => {
    const res = await invokeApp(app, { method: "GET", url: "/api/health" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  test("POST /api/auth/login issues cookie and GET /api/auth/me requires cookie", async () => {
    const unauth = await invokeApp(app, { method: "GET", url: "/api/auth/me" });
    expect(unauth.status).toBe(401);

    UserMock.findOne.mockResolvedValueOnce({
      _id: "u1",
      name: "Alice",
      email: "alice@example.com",
      role: "member",
      blocked: false,
      passwordHash: "hash",
    });
    compareMock.mockResolvedValueOnce(true);
    signMock.mockReturnValueOnce("jwt-cookie-token");

    const loginRes = await invokeApp(app, {
      method: "POST",
      url: "/api/auth/login",
      body: { email: "alice@example.com", password: "secret" },
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user).toEqual({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      role: "member",
    });
    const setCookie = String(loginRes.headers.get("set-cookie"));
    expect(setCookie).toContain("pulseworks_token=jwt-cookie-token");

    mockAuthUser({
      _id: "u1",
      name: "Alice",
      email: "alice@example.com",
      role: "member",
      blocked: false,
    });
    const meRes = await invokeApp(app, {
      method: "GET",
      url: "/api/auth/me",
      headers: { Cookie: "pulseworks_token=jwt-cookie-token" },
    });

    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("alice@example.com");
  });

  test("POST /api/auth/logout clears session cookie", async () => {
    const res = await invokeApp(app, { method: "POST", url: "/api/auth/logout" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Logged out" });
    expect(String(res.headers.get("set-cookie"))).toContain("pulseworks_token=;");
  });

  test("GET /api/users enforces admin role and returns user list for admin", async () => {
    mockAuthUser({ _id: "m1", role: "member", blocked: false });
    const memberRes = await invokeApp(app, {
      method: "GET",
      url: "/api/users",
      headers: { Cookie: "pulseworks_token=member-token" },
    });
    expect(memberRes.status).toBe(403);

    mockAuthUser({ _id: "a1", role: "admin", blocked: false });
    UserMock.find.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([{ _id: "m1", name: "Member" }]),
        }),
      }),
    });
    const adminRes = await invokeApp(app, {
      method: "GET",
      url: "/api/users",
      headers: { Cookie: "pulseworks_token=admin-token" },
    });

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.users).toEqual([{ _id: "m1", name: "Member" }]);
  });

  test("GET /api/tasks and POST /api/tasks enforce auth and admin authorization", async () => {
    mockAuthUser({ _id: "m1", role: "member", blocked: false });
    TaskMock.find.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([{ _id: "t1", title: "Write tests" }]),
        }),
      }),
    });

    const listRes = await invokeApp(app, {
      method: "GET",
      url: "/api/tasks",
      headers: { Cookie: "pulseworks_token=member-token" },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.body.tasks).toHaveLength(1);

    const memberCreateRes = await invokeApp(app, {
      method: "POST",
      url: "/api/tasks",
      headers: { Cookie: "pulseworks_token=member-token" },
      body: {
        title: "Forbidden",
        description: "Test",
        assignedTo: "m1",
      },
    });
    expect(memberCreateRes.status).toBe(403);
  });
});
