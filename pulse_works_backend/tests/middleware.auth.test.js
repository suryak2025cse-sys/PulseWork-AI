import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const verifyMock = jest.fn();
const findByIdMock = jest.fn();

jest.unstable_mockModule("jsonwebtoken", () => ({
  default: {
    verify: verifyMock,
  },
}));

jest.unstable_mockModule("../src/models/User.js", () => ({
  default: {
    findById: findByIdMock,
  },
}));

const { auth, admin } = await import("../src/middleware/auth.js");

function createRes() {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("auth and admin middleware", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret";
    jest.clearAllMocks();
  });

  test("auth returns 401 when pulseworks_token cookie is missing", async () => {
    const req = { cookies: {} };
    const res = createRes();
    const next = jest.fn();

    await auth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: "Login required" });
    expect(next).not.toHaveBeenCalled();
  });

  test("auth returns 401 when jwt.verify throws", async () => {
    verifyMock.mockImplementation(() => {
      throw new Error("bad token");
    });
    const req = { cookies: { pulseworks_token: "bad.jwt" } };
    const res = createRes();
    const next = jest.fn();

    await auth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: "Invalid session" });
    expect(next).not.toHaveBeenCalled();
  });

  test("auth returns 401 when user does not exist or is blocked", async () => {
    verifyMock.mockReturnValue({ id: "user-1" });
    findByIdMock.mockReturnValue({
      select: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
        _id: "user-1",
        blocked: true,
      }),
    });

    const req = { cookies: { pulseworks_token: "valid.jwt" } };
    const res1 = createRes();
    const next = jest.fn();

    await auth(req, res1, next);
    expect(res1.status).toHaveBeenCalledWith(401);
    expect(res1.json).toHaveBeenCalledWith({ message: "Account unavailable" });

    const res2 = createRes();
    await auth(req, res2, next);
    expect(res2.status).toHaveBeenCalledWith(401);
    expect(res2.json).toHaveBeenCalledWith({ message: "Account unavailable" });
    expect(next).not.toHaveBeenCalled();
  });

  test("auth attaches req.user and calls next for an active user", async () => {
    const activeUser = {
      _id: "user-1",
      name: "Alice",
      email: "alice@example.com",
      role: "member",
      blocked: false,
    };
    const selectMock = jest.fn().mockResolvedValue(activeUser);
    verifyMock.mockReturnValue({ id: "user-1" });
    findByIdMock.mockReturnValue({ select: selectMock });

    const req = { cookies: { pulseworks_token: "valid.jwt" } };
    const res = createRes();
    const next = jest.fn();

    await auth(req, res, next);

    expect(verifyMock).toHaveBeenCalledWith("valid.jwt", "test-secret");
    expect(findByIdMock).toHaveBeenCalledWith("user-1");
    expect(selectMock).toHaveBeenCalledWith("-passwordHash");
    expect(req.user).toEqual(activeUser);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("admin returns 403 for non-admin users", () => {
    const req = { user: { role: "member" } };
    const res = createRes();
    const next = jest.fn();

    admin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ message: "Admin only" });
    expect(next).not.toHaveBeenCalled();
  });

  test("admin calls next for admin users", () => {
    const req = { user: { role: "admin" } };
    const res = createRes();
    const next = jest.fn();

    admin(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});
