import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const hashMock = jest.fn();
const UserMock = {
  find: jest.fn(),
  countDocuments: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findById: jest.fn(),
};

jest.unstable_mockModule("bcryptjs", () => ({
  default: {
    hash: hashMock,
  },
}));

jest.unstable_mockModule("../src/models/User.js", () => ({
  default: UserMock,
}));

const {
  getUsers,
  getUserStats,
  createUser,
  updateUserBlockedStatus,
  deleteUser,
  updateCurrentUser,
} = await import("../src/controllers/userController.js");

function createRes() {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("userController", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  test("getUsers fetches users without passwordHash sorted descending", async () => {
    const list = [{ _id: "u1", name: "A" }];
    const leanMock = jest.fn().mockResolvedValue(list);
    const sortMock = jest.fn().mockReturnValue({ lean: leanMock });
    const selectMock = jest.fn().mockReturnValue({ sort: sortMock });
    UserMock.find.mockReturnValue({ select: selectMock });

    const res = createRes();
    await getUsers({}, res);

    expect(UserMock.find).toHaveBeenCalledTimes(1);
    expect(selectMock).toHaveBeenCalledWith("-passwordHash");
    expect(sortMock).toHaveBeenCalledWith({ createdAt: -1 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ users: list });
  });

  test("getUserStats returns aggregated user counts", async () => {
    UserMock.countDocuments
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(1);

    const res = createRes();
    await getUserStats({}, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      total: 10,
      admins: 2,
      members: 8,
      blocked: 1,
    });
  });

  test("createUser validates required fields and duplicate emails", async () => {
    const resMissing = createRes();
    await createUser({ body: { name: "  ", email: "a@b.com", password: "123" } }, resMissing);
    expect(resMissing.status).toHaveBeenCalledWith(400);
    expect(resMissing.json).toHaveBeenCalledWith({
      message: "Name, email and password are required",
    });

    UserMock.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: "existing" }),
      }),
    });
    const resDup = createRes();
    await createUser(
      { body: { name: "Bob", email: "BOB@example.com", password: "pw" } },
      resDup,
    );
    expect(UserMock.findOne).toHaveBeenCalledWith({ email: "bob@example.com" });
    expect(resDup.status).toHaveBeenCalledWith(400);
    expect(resDup.json).toHaveBeenCalledWith({ message: "Email already exists" });
  });

  test("createUser hashes password, creates member, and returns 201", async () => {
    UserMock.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    hashMock.mockResolvedValueOnce("hashed-secret");
    UserMock.create.mockResolvedValueOnce({
      _id: "u-new",
      name: "Bob",
      email: "bob@example.com",
      role: "member",
    });

    const res = createRes();
    await createUser(
      { body: { name: " Bob ", email: " Bob@Example.com ", password: "pw" } },
      res,
    );

    expect(hashMock).toHaveBeenCalledWith("pw", 10);
    expect(UserMock.create).toHaveBeenCalledWith({
      name: "Bob",
      email: "bob@example.com",
      passwordHash: "hashed-secret",
      role: "member",
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      user: {
        id: "u-new",
        name: "Bob",
        email: "bob@example.com",
        role: "member",
      },
    });
  });

  test("createUser handles Mongo duplicate key 11000 cleanly", async () => {
    UserMock.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    hashMock.mockResolvedValueOnce("hashed-secret");
    const dupErr = new Error("dup");
    dupErr.code = 11000;
    UserMock.create.mockRejectedValueOnce(dupErr);

    const res = createRes();
    await createUser(
      { body: { name: "Bob", email: "bob@example.com", password: "pw" } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ message: "Email already exists" });
  });

  test("updateUserBlockedStatus returns 404 if missing and 200 when updated", async () => {
    UserMock.findByIdAndUpdate.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    const res404 = createRes();
    await updateUserBlockedStatus(
      { params: { id: "u-missing" }, body: { blocked: true } },
      res404,
    );
    expect(res404.status).toHaveBeenCalledWith(404);

    const updated = { _id: "u-1", blocked: true };
    UserMock.findByIdAndUpdate.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(updated),
      }),
    });
    const res200 = createRes();
    await updateUserBlockedStatus(
      { params: { id: "u-1" }, body: { blocked: 1 } },
      res200,
    );
    expect(UserMock.findByIdAndUpdate).toHaveBeenCalledWith(
      "u-1",
      { blocked: true },
      { new: true },
    );
    expect(res200.status).toHaveBeenCalledWith(200);
    expect(res200.json).toHaveBeenCalledWith({ message: "Updated", user: updated });
  });

  test("deleteUser prevents deleting admin or missing user and deletes member", async () => {
    UserMock.findById.mockResolvedValueOnce({ _id: "a1", role: "admin" });
    const resAdmin = createRes();
    await deleteUser({ params: { id: "a1" } }, resAdmin);
    expect(resAdmin.status).toHaveBeenCalledWith(400);
    expect(resAdmin.json).toHaveBeenCalledWith({ message: "Cannot delete admin" });

    const deleteOneMock = jest.fn().mockResolvedValue({});
    UserMock.findById.mockResolvedValueOnce({
      _id: "m1",
      role: "member",
      deleteOne: deleteOneMock,
    });
    const resOk = createRes();
    await deleteUser({ params: { id: "m1" } }, resOk);
    expect(deleteOneMock).toHaveBeenCalledTimes(1);
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(resOk.json).toHaveBeenCalledWith({ message: "Deleted" });
  });

  test("updateCurrentUser validates name and updates current user profile", async () => {
    const resEmpty = createRes();
    await updateCurrentUser({ user: { _id: "u1" }, body: { name: "   " } }, resEmpty);
    expect(resEmpty.status).toHaveBeenCalledWith(400);
    expect(resEmpty.json).toHaveBeenCalledWith({ message: "Name required" });

    const updated = { _id: "u1", name: "New Name" };
    UserMock.findByIdAndUpdate.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(updated),
      }),
    });
    const resOk = createRes();
    await updateCurrentUser(
      { user: { _id: "u1" }, body: { name: " New Name " } },
      resOk,
    );
    expect(UserMock.findByIdAndUpdate).toHaveBeenCalledWith(
      "u1",
      { name: "New Name" },
      { new: true, runValidators: true },
    );
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(resOk.json).toHaveBeenCalledWith({ user: updated });
  });
});
