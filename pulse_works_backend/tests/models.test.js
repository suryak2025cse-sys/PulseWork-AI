import { describe, expect, test } from "@jest/globals";
import User from "../src/models/User.js";
import Task from "../src/models/Task.js";

describe("Mongoose model schemas", () => {
  test("User schema defines required fields, enums, and defaults", () => {
    const paths = User.schema.paths;

    expect(paths.name.isRequired).toBe(true);
    expect(paths.email.isRequired).toBe(true);
    expect(paths.email.options.unique).toBe(true);
    expect(paths.email.options.lowercase).toBe(true);
    expect(paths.passwordHash.isRequired).toBe(true);
    expect(paths.role.enumValues).toEqual(["admin", "member"]);
    expect(paths.role.defaultValue).toBe("member");
    expect(paths.blocked.defaultValue).toBe(false);
    expect(User.schema.options.timestamps).toBe(true);
  });

  test("Task schema defines required fields, enums, refs, and defaults", () => {
    const paths = Task.schema.paths;

    expect(paths.title.isRequired).toBe(true);
    expect(paths.description.isRequired).toBe(true);
    expect(paths.priority.enumValues).toEqual(["low", "medium", "high"]);
    expect(paths.priority.defaultValue).toBe("medium");
    expect(paths.status.enumValues).toEqual(["pending", "in_progress", "completed"]);
    expect(paths.status.defaultValue).toBe("pending");
    expect(paths.assignedTo.isRequired).toBe(true);
    expect(paths.assignedTo.options.ref).toBe("User");
    expect(paths.createdBy.isRequired).toBe(true);
    expect(paths.createdBy.options.ref).toBe("User");
    expect(Task.schema.options.timestamps).toBe(true);
  });
});
