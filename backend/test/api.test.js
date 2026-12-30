import { before, after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import http from "node:http";

process.env.JWT_SECRET = "isolated-tests-only-secret-with-more-than-32-characters";
process.env.JWT_EXPIRES_IN = "1h";
const [{ app, validateEnvironment }, { default: User }, { default: Task }] = await Promise.all([
  import("../server.js"), import("../models/User.js"), import("../models/Task.js"),
]);
const { utcStartOfDay } = await import("../utils/taskDates.js");

const secret = process.env.JWT_SECRET;
const priorities = { Low: 1, Medium: 2, High: 3 };
const users = new Map();
const tasks = new Map();
let server;
let baseUrl;
let lastTaskFilter;
let lastUpdateFilter;
let lastDeleteFilter;
let lastSort;
const doc = (value) => ({ ...value, toJSON() { const result = { ...this }; delete result.password; delete result.tokenVersion; delete result.toJSON; return result; } });
const query = (value) => ({ sort() { return this; }, skip() { return this; }, limit() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
const auth = (id) => {
  let user = users.get(String(id));
  if (!user) { user = doc({ _id: String(id), tokenVersion: 0 }); users.set(String(id), user); }
  return `Bearer ${jwt.sign({ id, tokenVersion: user.tokenVersion || 0 }, secret, { expiresIn: "1h" })}`;
};
const call = async (path, { method = "GET", token, body } = {}) => fetch(`${baseUrl}${path}`, { method, headers: { ...(token ? { authorization: token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
const matchesTask = (task, filter) => task.owner === String(filter.owner)
  && (!filter.status || (typeof filter.status === "object" ? task.status !== filter.status.$ne : task.status === filter.status))
  && (!filter.priority || task.priority === filter.priority)
  && (!filter.dueDate || new Date(task.dueDate) < filter.dueDate.$lt)
  && (!filter.$or || filter.$or.some((clause) => { const matcher = Object.values(clause)[0]; return new RegExp(matcher.$regex, matcher.$options).test(`${task.title} ${task.description}`); }));

User.findOne = ({ email }) => { const found = [...users.values()].find((user) => user.email === email) || null; return { select() { return Promise.resolve(found); }, then(resolve, reject) { return Promise.resolve(found).then(resolve, reject); } }; };
User.findById = async (id) => users.get(String(id)) || null;
User.create = async (value) => {
  if ([...users.values()].some((user) => user.email === value.email)) { const error = new Error("duplicate"); error.code = 11000; throw error; }
  const user = doc({ _id: `user-${users.size + 1}`, tokenVersion: 0, ...value }); users.set(user._id, user); return user;
};
User.updateOne = async (filter, update) => { const user = users.get(String(filter._id)); if (!user) return { matchedCount: 0 }; user.tokenVersion = (user.tokenVersion || 0) + update.$inc.tokenVersion; return { matchedCount: 1 }; };
Task.find = (filter) => {
  lastTaskFilter = filter;
  const rows = [...tasks.values()].filter((task) => matchesTask(task, filter)); let offset = 0; let take = rows.length;
  return { sort(value) { lastSort = value; return this; }, skip(value) { offset = value; return this; }, limit(value) { take = value; return this; }, then(resolve, reject) { return Promise.resolve(rows.slice(offset, offset + take)).then(resolve, reject); } };
};
Task.countDocuments = async (filter) => [...tasks.values()].filter((task) => matchesTask(task, filter)).length;
Task.aggregate = async (pipeline) => { const filter = pipeline[0].$match; const owned = [...tasks.values()].filter((task) => matchesTask(task, filter)); if (pipeline.some((stage) => stage.$group)) return owned.length ? [{ total: owned.length, pending: owned.filter((task) => task.status === "Pending").length, progress: owned.filter((task) => task.status === "In Progress").length, completed: owned.filter((task) => task.status === "Completed").length, high: owned.filter((task) => task.priority === "High").length, overdue: owned.filter((task) => task.dueDate && new Date(task.dueDate) < utcStartOfDay() && task.status !== "Completed").length }] : []; const offset = pipeline.find((stage) => Object.hasOwn(stage, "$skip")).$skip; const limit = pipeline.find((stage) => Object.hasOwn(stage, "$limit")).$limit; return owned.sort((a, b) => priorities[b.priority] - priorities[a.priority]).slice(offset, offset + limit); };
Task.create = async (value) => { const task = { _id: String(tasks.size + 1).padStart(24, "0"), createdAt: new Date(), updatedAt: new Date(), ...value }; task.status ||= "Pending"; task.priority ||= "Medium"; task.description ||= ""; task.dueDate ??= null; tasks.set(task._id, task); return task; };
Task.findOneAndUpdate = async (filter, updates) => { lastUpdateFilter = filter; const task = tasks.get(String(filter._id)); if (!task || task.owner !== String(filter.owner)) return null; Object.assign(task, updates); return task; };
Task.findOneAndDelete = async (filter) => { lastDeleteFilter = filter; const task = tasks.get(String(filter._id)); if (!task || task.owner !== String(filter.owner)) return null; tasks.delete(String(filter._id)); return task; };

before(async () => { server = http.createServer(app); await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve)); baseUrl = `http://127.0.0.1:${server.address().port}`; });
after(async () => { server.closeAllConnections(); await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
beforeEach(() => { users.clear(); tasks.clear(); lastTaskFilter = lastUpdateFilter = lastDeleteFilter = lastSort = undefined; });

describe("authentication API", () => {
  it("registers with bcrypt, returns a JWT and never exposes the password", async () => {
    const response = await call("/api/auth/register", { method: "POST", body: { name: "Test User", email: "one@example.com", password: "correct-horse" } });
    const result = await response.json(); const stored = [...users.values()][0];
    assert.equal(response.status, 201); assert.equal(result.success, true); assert.ok(jwt.verify(result.token, secret));
    assert.equal(jwt.verify(result.token, secret).tokenVersion, 0);
    assert.notEqual(stored.password, "correct-horse"); assert.equal(await bcrypt.compare("correct-horse", stored.password), true);
    assert.equal("password" in result.user, false); assert.equal("tokenVersion" in result.user, false);
  });
  it("logs in for a valid password and rejects invalid credentials", async () => {
    const stored = doc({ _id: "user-login", name: "Login User", email: "login@example.com", password: await bcrypt.hash("correct-horse", 4) }); users.set(stored._id, stored);
    User.findOne = () => ({ select: async () => stored, then: (resolve, reject) => Promise.resolve(stored).then(resolve, reject) });
    const good = await call("/api/auth/login", { method: "POST", body: { email: stored.email, password: "correct-horse" } });
    const bad = await call("/api/auth/login", { method: "POST", body: { email: stored.email, password: "wrong-password" } });
    assert.equal(good.status, 200); assert.equal(bad.status, 401); User.findOne = ({ email }) => { const found = [...users.values()].find((user) => user.email === email) || null; return { select() { return Promise.resolve(found); }, then(resolve, reject) { return Promise.resolve(found).then(resolve, reject); } }; };
  });
  it("rejects duplicate registrations and invalid request input", async () => {
    users.set("user-one", doc({ _id: "user-one", email: "one@example.com", password: "hash" }));
    const duplicate = await call("/api/auth/register", { method: "POST", body: { name: "Another User", email: "one@example.com", password: "password-123" } });
    const invalid = await call("/api/auth/register", { method: "POST", body: { name: "A", email: "bad", password: "short" } });
    assert.equal(duplicate.status, 409); assert.equal(invalid.status, 400); assert.ok((await invalid.json()).errors.length > 0);
  });
  it("rejects passwords that exceed bcrypt's 72-byte input limit", async () => {
    const overLimit = "a".repeat(71) + "é";
    assert.equal(Buffer.byteLength(overLimit, "utf8"), 73);
    const registration = await call("/api/auth/register", { method: "POST", body: { name: "Byte Limit", email: "bytes@example.com", password: overLimit } });
    const login = await call("/api/auth/login", { method: "POST", body: { email: "bytes@example.com", password: overLimit } });
    const boundary = await call("/api/auth/register", { method: "POST", body: { name: "Byte Limit", email: "boundary@example.com", password: "a".repeat(72) } });
    assert.equal(registration.status, 400); assert.equal(login.status, 400); assert.equal(boundary.status, 201);
  });
  it("revokes existing JWTs when logging out", async () => {
    users.set("user-logout", doc({ _id: "user-logout", name: "Logout User", email: "logout@example.com", tokenVersion: 0 }));
    const token = auth("user-logout");
    const beforeLogout = await call("/api/auth/me", { token });
    const logout = await call("/api/auth/logout", { method: "POST", token });
    const afterLogout = await call("/api/auth/me", { token });
    assert.equal(beforeLogout.status, 200); assert.equal(logout.status, 200); assert.equal(afterLogout.status, 401);
  });
  it("protects profile and returns only the authenticated user's profile", async () => {
    users.set("user-profile", doc({ _id: "user-profile", name: "Profile User", email: "profile@example.com", password: "secret-hash" }));
    const denied = await call("/api/auth/me"); const allowed = await call("/api/auth/me", { token: auth("user-profile") });
    const expired = await call("/api/auth/me", { token: `Bearer ${jwt.sign({ id: "user-profile" }, secret, { expiresIn: -1 })}` });
    assert.equal(denied.status, 401); assert.equal(allowed.status, 200); assert.equal(expired.status, 401); assert.equal((await allowed.json()).user._id, "user-profile");
  });
});

describe("task API isolation and validation", () => {
  it("creates, reads, updates status and deletes tasks for their owner", async () => {
    const token = auth("owner-a");
    const created = await call("/api/tasks", { method: "POST", token, body: { title: "Write report", description: "Draft it", priority: "High" } });
    const task = (await created.json()).task; assert.equal(created.status, 201); assert.equal(task.owner, "owner-a");
    const read = await call("/api/tasks?status=Pending&priority=High&search=report&page=1&limit=10", { token });
    const readBody = await read.json(); assert.equal(read.status, 200); assert.equal(readBody.tasks.length, 1, JSON.stringify({ filter: lastTaskFilter, tasks: [...tasks.values()] })); assert.equal(String(lastTaskFilter.owner), "owner-a");
    const updated = await call(`/api/tasks/${task._id}`, { method: "PATCH", token, body: { status: "Completed" } });
    assert.equal(updated.status, 200); assert.equal((await updated.json()).task.status, "Completed"); assert.equal(String(lastUpdateFilter.owner), "owner-a");
    const deleted = await call(`/api/tasks/${task._id}`, { method: "DELETE", token });
    assert.equal(deleted.status, 200); assert.equal(String(lastDeleteFilter.owner), "owner-a");
  });
  it("prevents another user from reading, updating or deleting a task", async () => {
    tasks.set("000000000000000000000001", { _id: "000000000000000000000001", owner: "owner-a", title: "Private", description: "", status: "Pending", priority: "Low" });
    const read = await call("/api/tasks", { token: auth("owner-b") });
    const updated = await call("/api/tasks/000000000000000000000001", { method: "PATCH", token: auth("owner-b"), body: { title: "Hijack" } });
    const deleted = await call("/api/tasks/000000000000000000000001", { method: "DELETE", token: auth("owner-b") });
    assert.equal((await read.json()).tasks.length, 0); assert.equal(updated.status, 404); assert.equal(deleted.status, 404);
    assert.equal(String(lastTaskFilter.owner), "owner-b"); assert.equal(String(lastUpdateFilter.owner), "owner-b"); assert.equal(String(lastDeleteFilter.owner), "owner-b");
  });
  it("rejects invalid ids, fields, filters, and unauthenticated calls", async () => {
    const token = auth("owner-a");
    const invalidId = await call("/api/tasks/not-an-id", { method: "PATCH", token, body: { title: "x" } });
    const invalidStatus = await call("/api/tasks", { method: "POST", token, body: { title: "Bad", status: "Unknown" } });
    const invalidFilter = await call("/api/tasks?limit=999", { token }); const denied = await call("/api/tasks");
    assert.equal(invalidId.status, 400); assert.equal(invalidStatus.status, 400); assert.equal(invalidFilter.status, 400); assert.equal(denied.status, 401);
  });
  it("returns unfiltered dashboard totals scoped to the token owner", async () => {
    const owner = "00000000000000000000000a";
    tasks.set("one", { _id: "one", owner, title: "One", status: "Completed", priority: "High" });
    tasks.set("two", { _id: "two", owner, title: "Two", status: "Pending", priority: "Low", dueDate: new Date("2020-01-01T00:00:00Z") });
    tasks.set("other", { _id: "other", owner: "00000000000000000000000b", title: "Other", status: "Pending", priority: "High" });
    const response = await call("/api/tasks/summary", { token: auth(owner) }); const result = await response.json();
    assert.equal(response.status, 200); assert.deepEqual(result.summary, { total: 2, pending: 1, progress: 0, completed: 1, high: 1, overdue: 1 });
  });
  it("sorts tasks by priority and applies overdue filtering before pagination", async () => {
    const owner = "owner-sort";
    tasks.set("low", { _id: "low", owner, title: "Low", status: "Pending", priority: "Low", dueDate: new Date("2020-01-01T00:00:00Z") });
    tasks.set("high", { _id: "high", owner, title: "High", status: "In Progress", priority: "High", dueDate: new Date("2020-01-01T00:00:00Z") });
    tasks.set("done", { _id: "done", owner, title: "Done", status: "Completed", priority: "High", dueDate: new Date("2020-01-01T00:00:00Z") });
    const sorted = await call("/api/tasks?sort=priority&page=1&limit=1", { token: auth(owner) });
    const sortedBody = await sorted.json(); assert.equal(sorted.status, 200); assert.equal(sortedBody.tasks[0].title, "High"); assert.equal(sortedBody.pagination.pages, 3);
    const overdue = await call("/api/tasks?overdue=true&sort=dueDate", { token: auth(owner) });
    const overdueBody = await overdue.json(); assert.equal(overdue.status, 200); assert.deepEqual(overdueBody.tasks.map((task) => task.title).sort(), ["High", "Low"]);
    assert.equal(lastTaskFilter.status.$ne, "Completed"); assert.ok(lastTaskFilter.dueDate.$lt instanceof Date);
    await call("/api/tasks?sort=title", { token: auth(owner) }); assert.deepEqual(lastSort, { title: 1, _id: 1 });
    await call("/api/tasks?sort=dueDate", { token: auth(owner) }); assert.deepEqual(lastSort, { dueDate: 1, createdAt: -1, _id: -1 });
  });
  it("clamps an out-of-range page after filtering removes its final task", async () => {
    const owner = "owner-pages";
    tasks.set("000000000000000000000011", { _id: "000000000000000000000011", owner, title: "First", status: "Pending", priority: "Low" });
    tasks.set("000000000000000000000012", { _id: "000000000000000000000012", owner, title: "Second", status: "Pending", priority: "Low" });
    tasks.set("000000000000000000000013", { _id: "000000000000000000000013", owner, title: "Other status", status: "Completed", priority: "Low" });
    const secondPage = await call("/api/tasks?status=Pending&page=2&limit=1", { token: auth(owner) });
    assert.equal((await secondPage.json()).pagination.page, 2);
    await call("/api/tasks/000000000000000000000012", { method: "DELETE", token: auth(owner) });
    const clamped = await call("/api/tasks?status=Pending&page=2&limit=1", { token: auth(owner) }); const result = await clamped.json();
    assert.equal(result.pagination.page, 1); assert.equal(result.pagination.pages, 1); assert.equal(result.pagination.total, 1); assert.equal(result.tasks.length, 1);
  });
});

describe("operational responses", () => {
  it("validates required environment values and reports liveness/readiness separately", async () => {
    assert.throws(() => validateEnvironment({}), /Missing environment variable: MONGO_URI/);
    assert.throws(() => validateEnvironment({ MONGO_URI: "mongodb://test", JWT_SECRET: "short", CLIENT_URL: "http://localhost" }), /at least 32 characters/);
    assert.throws(() => validateEnvironment({ MONGO_URI: "not-a-mongodb-uri", JWT_SECRET: secret, CLIENT_URL: "http://localhost" }), /valid MongoDB connection URI/);
    assert.throws(() => validateEnvironment({ MONGO_URI: "mongodb://test", JWT_SECRET: secret, CLIENT_URL: "file:///tmp" }), /valid HTTP or HTTPS URL/);
    assert.throws(() => validateEnvironment({ MONGO_URI: " ", JWT_SECRET: secret, CLIENT_URL: "http://localhost" }), /Missing environment variable: MONGO_URI/);
    assert.doesNotThrow(() => validateEnvironment({ MONGO_URI: "mongodb://test", JWT_SECRET: secret, CLIENT_URL: "http://localhost" }));
    const live = await call("/api/health/live"); const ready = await call("/api/health/ready");
    assert.equal(live.status, 200); assert.equal(ready.status, 503); assert.equal((await ready.json()).database, "disconnected");
  });
  it("returns safe JSON for malformed requests and missing routes", async () => {
    const missing = await call("/not-found");
    const malformed = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    assert.equal(missing.status, 404); assert.equal(malformed.status, 400); assert.equal((await malformed.json()).message, "Malformed JSON request");
  });
  it("rate limits repeated authentication attempts", async () => {
    const responses = [];
    for (let index = 0; index < 6; index += 1) responses.push(await call("/api/auth/login", { method: "POST", body: { email: "missing@example.com", password: "bad-password" } }));
    assert.equal(responses.at(-1).status, 429);
  });
});
