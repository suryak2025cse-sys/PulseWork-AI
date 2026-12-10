import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const TaskMock = {
  find: jest.fn(),
  findById: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
  findByIdAndDelete: jest.fn(),
};

const UserMock = {
  findOne: jest.fn(),
};

const isValidObjectIdMock = jest.fn();

jest.unstable_mockModule("../src/models/Task.js", () => ({
  default: TaskMock,
}));

jest.unstable_mockModule("../src/models/User.js", () => ({
  default: UserMock,
}));

jest.unstable_mockModule("mongoose", () => ({
  default: {
    isValidObjectId: isValidObjectIdMock,
  },
}));

const {
  getRecentTasks,
  getTasksByStatus,
  getTasksByPriority,
  getTaskById,
  getTasks,
  getTaskStats,
  createTask,
  updateTaskStatus,
  deleteTask,
} = await import("../src/controllers/taskController.js");

function createRes() {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("taskController", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  test("getTasks scopes by role and handles DB errors cleanly", async () => {
    const tasks = [{ _id: "t1", title: "Task 1" }];
    const leanMock = jest.fn().mockResolvedValue(tasks);
    const sortMock = jest.fn().mockReturnValue({ lean: leanMock });
    const populateMock = jest.fn().mockReturnValue({ sort: sortMock });
    TaskMock.find.mockReturnValueOnce({ populate: populateMock });

    const resMember = createRes();
    await getTasks({ user: { _id: "u1", role: "member" } }, resMember);
    expect(TaskMock.find).toHaveBeenCalledWith({ assignedTo: "u1" });
    expect(resMember.status).toHaveBeenCalledWith(200);
    expect(resMember.json).toHaveBeenCalledWith({ tasks });

    TaskMock.find.mockImplementationOnce(() => {
      throw new Error("query error");
    });
    const resErr = createRes();
    await getTasks({ user: { _id: "a1", role: "admin" } }, resErr);
    expect(resErr.status).toHaveBeenCalledWith(500);
    expect(resErr.json).toHaveBeenCalledWith({ message: "Internal server error" });
  });

  test("getRecentTasks limits query to 5 tasks", async () => {
    const recent = [{ _id: "t1" }];
    const leanMock = jest.fn().mockResolvedValue(recent);
    const limitMock = jest.fn().mockReturnValue({ lean: leanMock });
    const sortMock = jest.fn().mockReturnValue({ limit: limitMock });
    const populateMock = jest.fn().mockReturnValue({ sort: sortMock });
    TaskMock.find.mockReturnValueOnce({ populate: populateMock });

    const res = createRes();
    await getRecentTasks({ user: { _id: "a1", role: "admin" } }, res);

    expect(TaskMock.find).toHaveBeenCalledWith({});
    expect(limitMock).toHaveBeenCalledWith(5);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ tasks: recent });
  });

  test("getTasksByStatus validates status and filters visible tasks", async () => {
    const resBad = createRes();
    await getTasksByStatus(
      { params: { status: "unknown" }, user: { _id: "u1", role: "admin" } },
      resBad,
    );
    expect(resBad.status).toHaveBeenCalledWith(400);
    expect(resBad.json).toHaveBeenCalledWith({ message: "Invalid status" });

    const tasks = [{ _id: "t1", status: "pending" }];
    TaskMock.find.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(tasks),
        }),
      }),
    });
    const resOk = createRes();
    await getTasksByStatus(
      { params: { status: "pending" }, user: { _id: "u1", role: "member" } },
      resOk,
    );
    expect(TaskMock.find).toHaveBeenCalledWith({
      assignedTo: "u1",
      status: "pending",
    });
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(resOk.json).toHaveBeenCalledWith({ tasks });
  });

  test("getTasksByPriority validates priority and filters visible tasks", async () => {
    const resBad = createRes();
    await getTasksByPriority(
      { params: { priority: "urgent" }, user: { _id: "u1", role: "admin" } },
      resBad,
    );
    expect(resBad.status).toHaveBeenCalledWith(400);
    expect(resBad.json).toHaveBeenCalledWith({ message: "Invalid priority" });

    const tasks = [{ _id: "t2", priority: "high" }];
    TaskMock.find.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(tasks),
        }),
      }),
    });
    const resOk = createRes();
    await getTasksByPriority(
      { params: { priority: "high" }, user: { _id: "a1", role: "admin" } },
      resOk,
    );
    expect(TaskMock.find).toHaveBeenCalledWith({ priority: "high" });
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(resOk.json).toHaveBeenCalledWith({ tasks });
  });

  test("getTaskById enforces ObjectId validation, existence, and ownership", async () => {
    isValidObjectIdMock.mockReturnValueOnce(false);
    const resBadId = createRes();
    await getTaskById(
      { params: { id: "not-an-id" }, user: { _id: "u1", role: "member" } },
      resBadId,
    );
    expect(resBadId.status).toHaveBeenCalledWith(400);

    isValidObjectIdMock.mockReturnValueOnce(true);
    TaskMock.findById.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    const res404 = createRes();
    await getTaskById(
      { params: { id: "507f1f77bcf86cd799439011" }, user: { _id: "u1", role: "admin" } },
      res404,
    );
    expect(res404.status).toHaveBeenCalledWith(404);

    isValidObjectIdMock.mockReturnValueOnce(true);
    TaskMock.findById.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: "507f1f77bcf86cd799439011",
          assignedTo: { _id: "other-user" },
        }),
      }),
    });
    const res403 = createRes();
    await getTaskById(
      { params: { id: "507f1f77bcf86cd799439011" }, user: { _id: "u1", role: "member" } },
      res403,
    );
    expect(res403.status).toHaveBeenCalledWith(403);

    const task = {
      _id: "507f1f77bcf86cd799439011",
      assignedTo: { _id: "u1" },
    };
    isValidObjectIdMock.mockReturnValueOnce(true);
    TaskMock.findById.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(task),
      }),
    });
    const res200 = createRes();
    await getTaskById(
      { params: { id: "507f1f77bcf86cd799439011" }, user: { _id: "u1", role: "member" } },
      res200,
    );
    expect(res200.status).toHaveBeenCalledWith(200);
    expect(res200.json).toHaveBeenCalledWith({ task });
  });

  test("getTaskStats counts total and per-status tasks", async () => {
    TaskMock.countDocuments
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(3);

    const res = createRes();
    await getTaskStats({ user: { _id: "u1", role: "member" } }, res);

    expect(TaskMock.countDocuments).toHaveBeenCalledWith({ assignedTo: "u1" });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      role: "member",
      total: 6,
      pending: 2,
      inProgress: 1,
      completed: 3,
    });
  });

  test("createTask requires active member assignee and creates task", async () => {
    UserMock.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    const resBad = createRes();
    await createTask(
      {
        user: { _id: "admin-1" },
        body: { title: "T", description: "D", priority: "low", assignedTo: "bad" },
      },
      resBad,
    );
    expect(resBad.status).toHaveBeenCalledWith(400);

    UserMock.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: "member-1" }),
      }),
    });
    const created = { _id: "t-1", title: "Deploy CI" };
    TaskMock.create.mockResolvedValueOnce(created);

    const resOk = createRes();
    await createTask(
      {
        user: { _id: "admin-1" },
        body: {
          title: "Deploy CI",
          description: "Configure GitHub Actions",
          priority: "high",
          assignedTo: "member-1",
        },
      },
      resOk,
    );
    expect(TaskMock.create).toHaveBeenCalledWith({
      title: "Deploy CI",
      description: "Configure GitHub Actions",
      priority: "high",
      assignedTo: "member-1",
      createdBy: "admin-1",
    });
    expect(resOk.status).toHaveBeenCalledWith(201);
    expect(resOk.json).toHaveBeenCalledWith({ task: created });
  });

  test("updateTaskStatus checks existence, permission, valid status, and saves", async () => {
    TaskMock.findById.mockResolvedValueOnce(null);
    const res404 = createRes();
    await updateTaskStatus(
      { params: { id: "t1" }, body: { status: "completed" }, user: { _id: "u1", role: "member" } },
      res404,
    );
    expect(res404.status).toHaveBeenCalledWith(404);

    TaskMock.findById.mockResolvedValueOnce({ _id: "t1", assignedTo: "other" });
    const res403 = createRes();
    await updateTaskStatus(
      { params: { id: "t1" }, body: { status: "completed" }, user: { _id: "u1", role: "member" } },
      res403,
    );
    expect(res403.status).toHaveBeenCalledWith(403);

    TaskMock.findById.mockResolvedValueOnce({ _id: "t1", assignedTo: "u1" });
    const res400 = createRes();
    await updateTaskStatus(
      { params: { id: "t1" }, body: { status: "bad" }, user: { _id: "u1", role: "member" } },
      res400,
    );
    expect(res400.status).toHaveBeenCalledWith(400);

    const saveMock = jest.fn().mockResolvedValue(true);
    const taskDoc = { _id: "t1", assignedTo: "u1", status: "pending", save: saveMock };
    TaskMock.findById.mockResolvedValueOnce(taskDoc);
    const res200 = createRes();
    await updateTaskStatus(
      { params: { id: "t1" }, body: { status: "completed" }, user: { _id: "u1", role: "member" } },
      res200,
    );
    expect(taskDoc.status).toBe("completed");
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(res200.status).toHaveBeenCalledWith(200);
    expect(res200.json).toHaveBeenCalledWith({ task: taskDoc });
  });

  test("deleteTask returns 404 if missing and 200 when deleted", async () => {
    TaskMock.findByIdAndDelete.mockResolvedValueOnce(null);
    const res404 = createRes();
    await deleteTask({ params: { id: "missing" } }, res404);
    expect(res404.status).toHaveBeenCalledWith(404);

    TaskMock.findByIdAndDelete.mockResolvedValueOnce({ _id: "t1" });
    const res200 = createRes();
    await deleteTask({ params: { id: "t1" } }, res200);
    expect(res200.status).toHaveBeenCalledWith(200);
    expect(res200.json).toHaveBeenCalledWith({ message: "Deleted" });
  });
});
