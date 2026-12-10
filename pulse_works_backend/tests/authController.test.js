import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const compareMock = jest.fn();
const signMock = jest.fn();
const findOneMock = jest.fn();

jest.unstable_mockModule("bcryptjs", () => ({
  default: {
    compare: compareMock,
  },
}));

jest.unstable_mockModule("jsonwebtoken", () => ({
  default: {
    sign: signMock,
  },
}));

jest.unstable_mockModule("../src/models/User.js", () => ({
  default: {
    findOne: findOneMock,
  },
}));

const { login, getCurrentUser, logout } = await import(
  "../src/controllers/authController.js"
);

function createRes() {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("authController", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-jwt-secret";
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  test("login rejects missing, blocked, or invalid-password users with 401", async () => {
    const res1 = createRes();
    findOneMock.mockResolvedValueOnce(null);
    await login(
      { body: { email: "  NOUSER@Example.com ", password: "secret" } },
      res1,
    );
    expect(findOneMock).toHaveBeenCalledWith({ email: "nouser@example.com" });
    expect(res1.status).toHaveBeenCalledWith(401);
    expect(res1.json).toHaveBeenCalledWith({
      message: "Invalid email or password",
    });

    const res2 = createRes();
    findOneMock.mockResolvedValueOnce({
      _id: "u1",
      blocked: true,
      passwordHash: "hash",
    });
    await login({ body: { email: "a@b.com", password: "secret" } }, res2);
    expect(res2.status).toHaveBeenCalledWith(401);

    const res3 = createRes();
    findOneMock.mockResolvedValueOnce({
      _id: "u2",
      blocked: false,
      passwordHash: "hash",
    });
    compareMock.mockResolvedValueOnce(false);
    await login({ body: { email: "a@b.com", password: "wrong" } }, res3);
    expect(compareMock).toHaveBeenCalledWith("wrong", "hash");
    expect(res3.status).toHaveBeenCalledWith(401);
  });

  test("login sets httpOnly cookie and returns sanitized user on valid credentials", async () => {
    const user = {
      _id: "u-123",
      name: "Admin User",
      email: "admin@pulseworks.ai",
      role: "admin",
      blocked: false,
      passwordHash: "hashed-pw",
    };
    findOneMock.mockResolvedValueOnce(user);
    compareMock.mockResolvedValueOnce(true);
    signMock.mockReturnValueOnce("signed-token");

    const res = createRes();
    await login(
      { body: { email: " ADMIN@pulseworks.ai ", password: "correct-pw" } },
      res,
    );

    expect(signMock).toHaveBeenCalledWith({ id: "u-123" }, "test-jwt-secret", {
      expiresIn: "1d",
    });
    expect(res.cookie).toHaveBeenCalledWith("pulseworks_token", "signed-token", {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 86400000,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      user: {
        id: "u-123",
        name: "Admin User",
        email: "admin@pulseworks.ai",
        role: "admin",
      },
    });
  });

  test("login returns 500 when database throws", async () => {
    findOneMock.mockRejectedValueOnce(new Error("db down"));
    const res = createRes();

    await login({ body: { email: "a@b.com", password: "pw" } }, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: "Internal server error" });
  });

  test("getCurrentUser returns 200 with req.user", async () => {
    const user = { _id: "u-1", name: "Jane", role: "member" };
    const res = createRes();

    await getCurrentUser({ user }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ user });
  });

  test("logout clears pulseworks_token cookie and returns 200", async () => {
    const res = createRes();

    await logout({}, res);

    expect(res.clearCookie).toHaveBeenCalledWith("pulseworks_token");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ message: "Logged out" });
  });
});
