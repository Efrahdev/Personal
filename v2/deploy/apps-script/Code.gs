"use strict";
var BudgetV2 = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/apps-script/main.ts
  var main_exports = {};
  __export(main_exports, {
    doGet: () => doGet,
    doPost: () => doPost,
    getStagingStatus: () => getStagingStatus,
    runStagingAcceptance: () => runStagingAcceptance,
    setupBudgetV2Staging: () => setupBudgetV2Staging
  });

  // src/domain/date.ts
  function calendarDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) throw new RangeError("Expected YYYY-MM-DD");
    const y = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (y < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) throw new RangeError("Invalid calendar date");
    return value;
  }
  function effectiveOn(date2, asOf) {
    return date2 <= asOf;
  }

  // src/domain/money.ts
  function paise(value) {
    if (!Number.isSafeInteger(value)) throw new RangeError("Unsafe paise amount");
    return value === 0 ? 0 : value;
  }

  // src/domain/validation.ts
  var ValidationError = class extends Error {
    constructor(code) {
      super(code);
      this.code = code;
    }
  };
  function requireValid(condition, code) {
    if (!condition) throw new ValidationError(code);
  }
  function record(value) {
    requireValid(value !== null && typeof value === "object" && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null), "invalid-object");
    return value;
  }
  function keys(value, allowed) {
    requireValid(Object.keys(value).every((k) => allowed.includes(k)), "unknown-field");
  }
  function identifier(value) {
    requireValid(typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value), "invalid-id");
    return value;
  }
  function integer(value, min) {
    requireValid(typeof value === "number" && Number.isSafeInteger(value) && value >= min, "invalid-integer");
    return value;
  }
  function optionalText(value, max2) {
    if (value === void 0) return void 0;
    requireValid(typeof value === "string" && value.length <= max2, "invalid-text");
    return value;
  }
  function parseAccount(input) {
    const v = record(input);
    keys(v, ["id", "kind", "name", "archived", "version", "purpose"]);
    requireValid(typeof v.kind === "string" && ["asset", "liability", "expense", "income", "equity", "clearing"].includes(v.kind), "invalid-account-kind");
    requireValid(typeof v.name === "string" && v.name.trim().length > 0 && v.name.length <= 256 && typeof v.archived === "boolean", "invalid-account");
    requireValid(v.purpose === void 0 || v.purpose === "card" && v.kind === "liability", "invalid-purpose");
    return { id: identifier(v.id), kind: v.kind, name: v.name, archived: v.archived, version: integer(v.version, 1), ...v.purpose === "card" ? { purpose: "card" } : {} };
  }
  function parseEvent(input) {
    const v = record(input);
    requireValid(typeof v.date === "string", "invalid-date");
    let date2;
    try {
      date2 = calendarDate(v.date);
    } catch {
      throw new ValidationError("invalid-date");
    }
    const note = optionalText(v.note, 1e4), member = optionalText(v.member, 256), tag = optionalText(v.tag, 256);
    const base = { id: identifier(v.id), date: date2, amount: paise(integer(v.amount, 1)), ...note !== void 0 ? { note } : {}, ...member !== void 0 ? { member } : {}, ...tag !== void 0 ? { tag } : {} };
    const fields = ["id", "date", "amount", "kind", "note", "member", "tag"];
    switch (v.kind) {
      case "expense":
      case "refund": {
        keys(v, [...fields, "categoryAccount", "fundingAccount", ...v.kind === "refund" ? ["linkedTxnId"] : []]);
        const pair = { categoryAccount: identifier(v.categoryAccount), fundingAccount: identifier(v.fundingAccount) };
        if (v.kind === "expense") return { ...base, kind: v.kind, ...pair };
        const link = v.linkedTxnId === void 0 ? void 0 : identifier(v.linkedTxnId);
        requireValid(link !== base.id, "self-linked-refund");
        return { ...base, kind: v.kind, ...pair, ...link !== void 0 ? { linkedTxnId: link } : {} };
      }
      case "income":
        keys(v, [...fields, "categoryAccount", "receivingAccount"]);
        return { ...base, kind: v.kind, categoryAccount: identifier(v.categoryAccount), receivingAccount: identifier(v.receivingAccount) };
      case "transfer":
        keys(v, [...fields, "sourceAccount", "destinationAccount"]);
        return { ...base, kind: v.kind, sourceAccount: identifier(v.sourceAccount), destinationAccount: identifier(v.destinationAccount) };
      case "card-payment":
        keys(v, [...fields, "cardAccount", "payingAccount"]);
        return { ...base, kind: v.kind, cardAccount: identifier(v.cardAccount), payingAccount: identifier(v.payingAccount) };
      case "reconciliation":
        keys(v, [...fields, "debitAccount", "creditAccount"]);
        return { ...base, kind: v.kind, debitAccount: identifier(v.debitAccount), creditAccount: identifier(v.creditAccount) };
      default:
        throw new ValidationError("invalid-event-kind");
    }
  }

  // src/domain/ledger.ts
  function accountIndex(input) {
    const result = /* @__PURE__ */ new Map();
    for (const value of input) {
      const account = parseAccount(value);
      requireValid(!result.has(account.id), "duplicate-account");
      result.set(account.id, account);
    }
    return result;
  }
  var balanceKinds = ["asset", "liability", "clearing"];
  function post(input, accounts, historical = false) {
    const e = parseEvent(input);
    const account = (id, kinds) => {
      const a = accounts.get(id);
      requireValid(a && a.id === id, "unknown-account");
      requireValid(historical || !a.archived, "archived-account");
      requireValid(kinds.includes(a.kind), "wrong-account-kind");
      return a;
    };
    const funding = (id) => {
      const a = account(id, balanceKinds);
      requireValid(a.kind !== "liability" || a.purpose === "card", "not-card-account");
      return a;
    };
    let debit, credit;
    switch (e.kind) {
      case "expense":
      case "refund":
        account(e.categoryAccount, ["expense"]);
        funding(e.fundingAccount);
        [debit, credit] = e.kind === "expense" ? [e.categoryAccount, e.fundingAccount] : [e.fundingAccount, e.categoryAccount];
        break;
      case "income":
        account(e.categoryAccount, ["income"]);
        account(e.receivingAccount, ["asset", "clearing"]);
        [debit, credit] = [e.receivingAccount, e.categoryAccount];
        break;
      case "transfer": {
        const from = account(e.sourceAccount, balanceKinds), to = account(e.destinationAccount, balanceKinds);
        requireValid(from.purpose !== "card" && to.purpose !== "card", "use-card-event");
        [debit, credit] = [to.id, from.id];
        break;
      }
      case "card-payment": {
        const card = account(e.cardAccount, ["liability"]);
        requireValid(card.purpose === "card", "not-card-account");
        account(e.payingAccount, ["asset", "clearing"]);
        [debit, credit] = [card.id, e.payingAccount];
        break;
      }
      case "reconciliation": {
        const d = account(e.debitAccount, [...balanceKinds, "equity"]), c = account(e.creditAccount, [...balanceKinds, "equity"]);
        requireValid(d.kind === "equity" !== (c.kind === "equity"), "reconciliation-needs-equity");
        [debit, credit] = [d.id, c.id];
        break;
      }
    }
    requireValid(debit !== credit, "same-account");
    return [{ accountId: debit, side: "debit", amount: e.amount }, { accountId: credit, side: "credit", amount: e.amount }];
  }
  function assertBalanced(lines) {
    requireValid(lines.length >= 2, "missing-postings");
    let net = BigInt(0);
    for (const line of lines) {
      identifier(line.accountId);
      integer(line.amount, 1);
      requireValid(line.side === "debit" || line.side === "credit", "invalid-side");
      net += BigInt(line.amount) * (line.side === "debit" ? BigInt(1) : -BigInt(1));
    }
    requireValid(net === BigInt(0), "unbalanced-journal");
  }
  function activeAsOf(history, asOf, cutoff = Number.MAX_SAFE_INTEGER) {
    calendarDate(asOf);
    integer(cutoff, 0);
    const latest = /* @__PURE__ */ new Map(), sequences = /* @__PURE__ */ new Set();
    for (const r of [...history].sort((a, b) => a.commitSeq - b.commitSeq)) {
      identifier(r.transactionId);
      integer(r.commitSeq, 1);
      integer(r.revision, 1);
      requireValid(!sequences.has(r.commitSeq), "duplicate-sequence");
      sequences.add(r.commitSeq);
      if (r.commitSeq > cutoff) continue;
      const previous = latest.get(r.transactionId);
      requireValid(r.revision === (previous?.revision ?? 0) + 1 && previous?.status !== "deleted", "invalid-revision-history");
      requireValid(r.status === "active" || r.status === "deleted" && previous && r.lines.length === 0, "invalid-revision-status");
      if (r.status === "active") {
        requireValid(r.event.id === r.transactionId, "transaction-id-mismatch");
        parseEvent(r.event);
        assertBalanced(r.lines);
      }
      latest.set(r.transactionId, r);
    }
    return [...latest.values()].filter((r) => r.status === "active" && effectiveOn(r.event.date, asOf));
  }
  function project(history, accounts, asOf, cutoff = Number.MAX_SAFE_INTEGER) {
    const totals = /* @__PURE__ */ new Map();
    for (const r of activeAsOf(history, asOf, cutoff)) {
      const expected = post(r.event, accounts, true);
      requireValid(expected.length === r.lines.length && expected.every((l, i) => {
        const actual = r.lines[i];
        return actual && actual.accountId === l.accountId && actual.side === l.side && actual.amount === l.amount;
      }), "posting-mismatch");
      for (const l of r.lines) totals.set(l.accountId, (totals.get(l.accountId) ?? BigInt(0)) + BigInt(l.amount) * (l.side === "debit" ? BigInt(1) : -BigInt(1)));
    }
    return new Map([...totals].map(([id, value]) => {
      requireValid(value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= -BigInt(Number.MAX_SAFE_INTEGER), "balance-overflow");
      return [id, paise(Number(value))];
    }));
  }

  // src/application/commit-plan.ts
  function timestamp(value) {
    requireValid(typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value, "invalid-clock");
    return value;
  }
  function planCommit(cmd, latest, accounts, seq, clock) {
    const transactionId = cmd.kind === "save" ? cmd.event.id : cmd.transactionId;
    const old = latest.get(transactionId), currentRevision = old?.revision ?? 0;
    if (cmd.expectedRevision !== currentRevision) return { result: { status: "conflict", operationId: cmd.operationId, currentRevision } };
    requireValid(old?.status !== "deleted", "deleted-transaction");
    requireValid(cmd.kind !== "delete" || old, "unknown-transaction");
    const revision = integer(currentRevision + 1, 1), commitSeq = integer(seq, 1);
    integer(seq + 1, 1);
    const meta = { transactionId, revision, commitSeq, recordedAt: timestamp(clock()) };
    const next = cmd.kind === "save" ? { ...meta, status: "active", event: cmd.event, lines: post(cmd.event, accounts) } : { ...meta, status: "deleted", lines: [] };
    const prospective = new Map(latest);
    prospective.set(transactionId, next);
    validateRefunds(prospective);
    return { next, result: { status: "committed", operationId: cmd.operationId, revision, commitSeq } };
  }
  function validateRefunds(latest) {
    const sums = /* @__PURE__ */ new Map();
    for (const r of latest.values()) if (r.status === "active" && r.event.kind === "refund" && r.event.linkedTxnId !== void 0) {
      const e = r.event, id = r.event.linkedTxnId, p = latest.get(id);
      requireValid(p?.status === "active" && p.event.kind === "expense", "unknown-refund-purchase");
      requireValid(e.categoryAccount === p.event.categoryAccount && e.fundingAccount === p.event.fundingAccount && e.date >= p.event.date, "refund-purchase-mismatch");
      const sum = (sums.get(id) ?? BigInt(0)) + BigInt(e.amount);
      requireValid(sum <= BigInt(p.event.amount), "refund-exceeds-purchase");
      sums.set(id, sum);
    }
  }

  // src/domain/financial-config.ts
  var reminderKey = (v) => JSON.stringify([v.cardId, v.statementId, v.due, v.recipientId]);
  var intentKey = (v, slot) => JSON.stringify([reminderKey(v), slot, "push"]);
  var date = (v) => {
    requireValid(typeof v === "string", "invalid-date");
    try {
      return calendarDate(v);
    } catch {
      throw new ValidationError("invalid-date");
    }
  };
  var bool = (v) => {
    requireValid(typeof v === "boolean", "invalid-boolean");
    return v;
  };
  var signed = (v) => {
    requireValid(typeof v === "number" && Number.isSafeInteger(v), "invalid-amount");
    return paise(v);
  };
  function configKey(v) {
    switch (v.kind) {
      case "budget":
        return JSON.stringify([v.kind, v.snapshot.period.id]);
      case "wealth-policy":
        return JSON.stringify([v.kind, v.policy.accountId, v.effectiveFrom]);
      case "card-window":
        return JSON.stringify([v.kind, v.cardId, v.window.id]);
      case "observation":
        return JSON.stringify([v.kind, v.observation.id]);
      case "reminder-state":
        return JSON.stringify([v.kind, reminderKey(v.identity)]);
      case "reminder-intent":
        return JSON.stringify([v.kind, intentKey(v.identity, v.slot)]);
    }
  }
  function parseConfigCommand(input, accounts) {
    const c = record(input);
    keys(c, ["operationId", "expectedVersion", "value"]);
    const v = record(c.value), base = { operationId: identifier(c.operationId), expectedVersion: integer(c.expectedVersion, 0) };
    let value;
    switch (v.kind) {
      case "budget": {
        keys(v, ["kind", "snapshot"]);
        const s = record(v.snapshot);
        keys(s, ["period", "allocations"]);
        const p = record(s.period);
        keys(p, ["id", "start", "end"]);
        const period = { id: identifier(p.id), start: date(p.start), end: date(p.end) };
        requireValid(period.start <= period.end, "invalid-period");
        requireValid(Array.isArray(s.allocations) && s.allocations.length <= 300, "invalid-allocations");
        const seen = /* @__PURE__ */ new Set();
        const allocations = s.allocations.map((raw) => {
          const a = record(raw);
          keys(a, ["accountId", "group", "unplanned", "amount"]);
          const accountId = identifier(a.accountId), unplanned = bool(a.unplanned), amount = a.amount === null ? null : paise(integer(a.amount, 0));
          requireValid(accounts.get(accountId)?.kind === "expense" && !seen.has(accountId), "invalid-allocation-account");
          seen.add(accountId);
          requireValid(typeof a.group === "string" && ["Fixed", "Variable", "Discretionary", "Sinking"].includes(a.group) && (!unplanned || amount === 0), "invalid-allocation");
          return { accountId, group: a.group, unplanned, amount };
        });
        value = { kind: v.kind, snapshot: { period, allocations } };
        break;
      }
      case "wealth-policy": {
        keys(v, ["kind", "effectiveFrom", "policy"]);
        const p = record(v.policy);
        keys(p, ["accountId", "counted", "liquid", "knownFrom"]);
        const accountId = identifier(p.accountId), a = accounts.get(accountId);
        requireValid(a && (a.kind === "asset" || a.kind === "liability"), "invalid-wealth-account");
        value = { kind: v.kind, effectiveFrom: date(v.effectiveFrom), policy: { accountId, counted: bool(p.counted), liquid: bool(p.liquid), knownFrom: p.knownFrom === null ? null : date(p.knownFrom) } };
        break;
      }
      case "card-window": {
        keys(v, ["kind", "cardId", "window"]);
        const cardId = identifier(v.cardId), a = accounts.get(cardId), w = record(v.window);
        keys(w, ["id", "start", "statementDate", "dueDate", "ruleVersion"]);
        requireValid(a?.kind === "liability" && a.purpose === "card", "not-card-account");
        const window = { id: identifier(w.id), start: date(w.start), statementDate: date(w.statementDate), dueDate: date(w.dueDate), ruleVersion: integer(w.ruleVersion, 1) };
        requireValid(window.start <= window.statementDate && window.statementDate < window.dueDate, "invalid-statement-window");
        value = { kind: v.kind, cardId, window };
        break;
      }
      case "observation": {
        keys(v, ["kind", "observation", "equityAccount", "statementId"]);
        const o = record(v.observation);
        keys(o, ["id", "accountId", "date", "capturedAt", "coveredThroughSeq", "observed"]);
        const accountId = identifier(o.accountId), a = accounts.get(accountId), equityAccount = identifier(v.equityAccount);
        requireValid(a && (a.kind === "asset" || a.kind === "liability") && accounts.get(equityAccount)?.kind === "equity", "invalid-observation-account");
        requireValid(typeof o.capturedAt === "string", "invalid-clock");
        const observation = { id: identifier(o.id), accountId, date: date(o.date), capturedAt: timestamp(o.capturedAt), coveredThroughSeq: integer(o.coveredThroughSeq, 0), observed: signed(o.observed) };
        const statementId = v.statementId === void 0 ? void 0 : identifier(v.statementId);
        requireValid(a.purpose === "card" === (statementId !== void 0), "statement-assignment-required");
        value = { kind: v.kind, observation, equityAccount, ...statementId === void 0 ? {} : { statementId } };
        break;
      }
      case "reminder-state":
      case "reminder-intent": {
        const i = record(v.identity);
        keys(i, ["cardId", "statementId", "due", "recipientId"]);
        const identity = { cardId: identifier(i.cardId), statementId: identifier(i.statementId), due: date(i.due), recipientId: identifier(i.recipientId) };
        requireValid(accounts.get(identity.cardId)?.purpose === "card", "not-card-account");
        if (v.kind === "reminder-state") {
          keys(v, ["kind", "identity", "dismissed", "done", "snoozeUntil"]);
          value = { kind: v.kind, identity, dismissed: bool(v.dismissed), done: bool(v.done), snoozeUntil: v.snoozeUntil === null ? null : integer(v.snoozeUntil, 0) };
        } else {
          keys(v, ["kind", "identity", "slot"]);
          requireValid(typeof v.slot === "string" && /^\d{4}-\d{2}-\d{2}T(09|15|21)$/.test(v.slot), "invalid-slot");
          date(v.slot.slice(0, 10));
          value = { kind: v.kind, identity, slot: v.slot };
        }
        break;
      }
      default:
        throw new ValidationError("invalid-config-kind");
    }
    const out = { ...base, value };
    requireValid(JSON.stringify(out).length <= 45e3, "config-too-large");
    return out;
  }
  function configAt(history, cutoff = Number.MAX_SAFE_INTEGER) {
    integer(cutoff, 0);
    const latest = /* @__PURE__ */ new Map();
    for (const r of history) if (r.seq <= cutoff) latest.set(configKey(r.command.value), r);
    return latest;
  }
  function validateConfigChange(value, latest) {
    const old = latest.get(configKey(value))?.command.value;
    switch (value.kind) {
      case "budget": {
        const p = value.snapshot.period;
        if (old?.kind === "budget") requireValid(JSON.stringify(old.snapshot.period) === JSON.stringify(p), "immutable-period-boundary");
        for (const r of latest.values()) {
          const v = r.command.value;
          if (v.kind === "budget" && v.snapshot.period.id !== p.id) requireValid(v.snapshot.period.end < p.start || v.snapshot.period.start > p.end, "overlapping-budget-period");
        }
        break;
      }
      case "card-window": {
        const w = value.window;
        if (old?.kind === "card-window") requireValid(old.window.start === w.start && old.window.statementDate === w.statementDate && w.ruleVersion >= old.window.ruleVersion, "immutable-statement-boundary");
        for (const r of latest.values()) {
          const v = r.command.value;
          if (v.kind === "card-window" && v.cardId === value.cardId && v.window.id !== w.id) requireValid(v.window.statementDate < w.start || v.window.start > w.statementDate, "overlapping-statement-window");
        }
        break;
      }
      case "observation":
        requireValid(!old, "observation-id-used");
        if (value.statementId !== void 0) requireValid(latest.get(JSON.stringify(["card-window", value.observation.accountId, value.statementId])), "unknown-statement-window");
        break;
      case "reminder-state":
      case "reminder-intent": {
        const i = value.identity, w = latest.get(JSON.stringify(["card-window", i.cardId, i.statementId]))?.command.value;
        requireValid(w?.kind === "card-window" && w.window.dueDate === i.due, "stale-reminder");
        if (value.kind === "reminder-intent") requireValid(!old, "intent-already-recorded");
        break;
      }
      case "wealth-policy":
        break;
    }
  }
  function reportingConfig(history, asOf, cutoff = Number.MAX_SAFE_INTEGER) {
    calendarDate(asOf);
    const latest = configAt(history, cutoff), policies = /* @__PURE__ */ new Map();
    let budget = null;
    for (const r of latest.values()) {
      const v = r.command.value;
      if (v.kind === "budget" && v.snapshot.period.start <= asOf && v.snapshot.period.end >= asOf) budget = v.snapshot;
      if (v.kind === "wealth-policy" && v.effectiveFrom <= asOf && (!policies.has(v.policy.accountId) || policies.get(v.policy.accountId).effectiveFrom < v.effectiveFrom)) policies.set(v.policy.accountId, v);
    }
    return { budget, policies: [...policies.values()].map((x) => x.policy) };
  }
  function cardConfig(history, cardId, cutoff = Number.MAX_SAFE_INTEGER) {
    const windows = [], assignments = [];
    for (const r of configAt(history, cutoff).values()) {
      const v = r.command.value;
      if (v.kind === "card-window" && v.cardId === cardId) windows.push(v.window);
      if (v.kind === "observation" && v.observation.accountId === cardId && v.statementId !== void 0 && r.journalSeq !== null) assignments.push({ transactionId: v.observation.id, statementId: v.statementId });
    }
    return { windows, assignments };
  }
  function reminderConfig(history, recipientId) {
    const states = [], alreadyAttempted = /* @__PURE__ */ new Set();
    for (const r of configAt(history).values()) {
      const v = r.command.value;
      if (v.kind === "reminder-state" && v.identity.recipientId === recipientId) states.push({ key: reminderKey(v.identity), dismissed: v.dismissed, done: v.done, snoozeUntil: v.snoozeUntil });
      if (v.kind === "reminder-intent" && v.identity.recipientId === recipientId) alreadyAttempted.add(intentKey(v.identity, v.slot));
    }
    return { states, alreadyAttempted };
  }

  // src/domain/reporting.ts
  var max = BigInt(Number.MAX_SAFE_INTEGER);
  function checkedPaise(value) {
    requireValid(value >= -max && value <= max, "report-overflow");
    return paise(Number(value));
  }
  function accumulate(map, id, n) {
    map.set(id, (map.get(id) ?? BigInt(0)) + n);
  }
  function narrow(map) {
    return new Map([...map].map(([id, v]) => [id, checkedPaise(v)]));
  }
  function reportFinance(history, accounts, asOf, budget, policies, cutoff = Number.MAX_SAFE_INTEGER) {
    calendarDate(asOf);
    integer(cutoff, 0);
    const period = budget.period;
    identifier(period.id);
    calendarDate(period.start);
    calendarDate(period.end);
    requireValid(period.start <= asOf && asOf <= period.end, "as-of-outside-budget-period");
    const expense = /* @__PURE__ */ new Map(), income = /* @__PURE__ */ new Map(), balances = /* @__PURE__ */ new Map();
    let transfers = BigInt(0);
    for (const r of activeAsOf(history, asOf, cutoff)) {
      const expected = post(r.event, accounts, true);
      requireValid(expected.length === r.lines.length && expected.every((l, i) => {
        const a = r.lines[i];
        return a && a.accountId === l.accountId && a.side === l.side && a.amount === l.amount;
      }), "posting-mismatch");
      for (const l of r.lines) accumulate(balances, l.accountId, BigInt(l.amount) * (l.side === "debit" ? BigInt(1) : -BigInt(1)));
      const e = r.event;
      if (e.date < period.start) continue;
      const amount = BigInt(e.amount);
      switch (e.kind) {
        case "expense":
          accumulate(expense, e.categoryAccount, amount);
          break;
        case "refund":
          accumulate(expense, e.categoryAccount, -amount);
          break;
        case "income":
          accumulate(income, e.categoryAccount, amount);
          break;
        case "transfer":
        case "card-payment":
          transfers += amount;
          break;
        case "reconciliation":
          break;
      }
    }
    const allocations = /* @__PURE__ */ new Map();
    for (const a of budget.allocations) {
      identifier(a.accountId);
      requireValid(accounts.get(a.accountId)?.kind === "expense" && !allocations.has(a.accountId), "invalid-allocation-account");
      requireValid(["Fixed", "Variable", "Discretionary", "Sinking"].includes(a.group) && typeof a.unplanned === "boolean", "invalid-allocation");
      if (a.amount !== null) integer(a.amount, 0);
      requireValid(!a.unplanned || a.amount === 0, "unplanned-budget-must-be-zero");
      allocations.set(a.accountId, a);
    }
    const rows = [], unknownAllocations = [], groups = /* @__PURE__ */ new Map([["Fixed", BigInt(0)], ["Variable", BigInt(0)], ["Discretionary", BigInt(0)], ["Sinking", BigInt(0)], ["Unclassified", BigInt(0)]]);
    let spent = BigInt(0), earned = BigInt(0), knownAllocated = BigInt(0), knownRemaining = BigInt(0);
    for (const id of new Set([...accounts.values()].filter((a) => a.kind === "expense" && !a.archived).map((a) => a.id).concat([...allocations.keys()], [...expense.keys()]))) {
      const a = allocations.get(id), net = expense.get(id) ?? BigInt(0);
      spent += net;
      accumulate(groups, a?.group ?? "Unclassified", net);
      const allocation = a?.amount ?? null;
      let remaining = null;
      if (allocation === null) unknownAllocations.push(id);
      else {
        const cap = BigInt(allocation);
        knownAllocated += cap;
        remaining = cap > BigInt(0) && cap - net > BigInt(0) ? cap - net : BigInt(0);
        knownRemaining += remaining;
      }
      rows.push({ accountId: id, group: a?.group ?? "Unclassified", unplanned: a?.unplanned ?? null, allocated: allocation, spent: checkedPaise(net), remaining: remaining === null ? null : checkedPaise(remaining) });
    }
    for (const v of income.values()) earned += v;
    const budgetComplete = unknownAllocations.length === 0;
    const totals = { income: checkedPaise(earned), expenditure: checkedPaise(spent), savings: checkedPaise(earned - spent), transferVolume: checkedPaise(transfers) };
    const budgetResult = { period, rows, groups: narrow(groups), incomeByCategory: narrow(income), knownAllocated: checkedPaise(knownAllocated), knownRemaining: checkedPaise(knownRemaining), remaining: budgetComplete ? checkedPaise(knownRemaining) : null, unknownAllocations };
    const wealth = wealthFromBalances(accounts, balances, asOf, policies, budgetComplete ? knownRemaining : null);
    return { asOf, cutoff, totals, budget: budgetResult, balances: narrow(balances), wealth };
  }
  function wealthFromBalances(accounts, balances, asOf, policies, reserved) {
    const policy = /* @__PURE__ */ new Map();
    for (const p of policies) {
      const a = accounts.get(identifier(p.accountId));
      requireValid(a && (a.kind === "asset" || a.kind === "liability") && !policy.has(p.accountId) && typeof p.counted === "boolean" && typeof p.liquid === "boolean", "invalid-wealth-policy");
      if (p.knownFrom !== null) calendarDate(p.knownFrom);
      policy.set(p.accountId, p);
    }
    const unknownAccounts = [], unresolvedClearing = [];
    let liquidAssets = BigInt(0), nonLiquidAssets = BigInt(0), liabilities = BigInt(0), cardCredit = BigInt(0);
    for (const a of accounts.values()) {
      const value = balances.get(a.id) ?? BigInt(0);
      if (a.kind === "clearing") {
        if (value !== BigInt(0)) unresolvedClearing.push(a.id);
        continue;
      }
      if (a.kind !== "asset" && a.kind !== "liability") continue;
      const p = policy.get(a.id);
      if (p?.counted === false) continue;
      if (!p || p.knownFrom === null || p.knownFrom > asOf) {
        unknownAccounts.push(a.id);
        continue;
      }
      if (value < BigInt(0)) liabilities -= value;
      else if (a.purpose === "card") cardCredit += value;
      else if (p.liquid) liquidAssets += value;
      else nonLiquidAssets += value;
    }
    const netDebt = liabilities - cardCredit, knownNetWorth = liquidAssets + nonLiquidAssets - netDebt, complete = unknownAccounts.length === 0 && unresolvedClearing.length === 0;
    const available = complete && reserved !== null ? liquidAssets - netDebt - reserved : null;
    return { liquidAssets: checkedPaise(liquidAssets), nonLiquidAssets: checkedPaise(nonLiquidAssets), grossLiabilities: checkedPaise(liabilities), cardCredit: checkedPaise(cardCredit), netLiabilities: checkedPaise(netDebt), knownNetWorthBeforeBudget: checkedPaise(knownNetWorth), conventionalNetWorth: complete ? checkedPaise(knownNetWorth) : null, availableLiquid: available === null ? null : checkedPaise(available), ownerNetWorth: available === null ? null : checkedPaise(available + nonLiquidAssets), unknownAccounts, unresolvedClearing, complete: complete && reserved !== null };
  }

  // src/application/reconciliation.ts
  function planReconciliation(history, accounts, observation, equityAccount, today2) {
    identifier(observation.id);
    identifier(observation.accountId);
    identifier(equityAccount);
    calendarDate(observation.date);
    calendarDate(today2);
    timestamp(observation.capturedAt);
    paise(observation.observed);
    integer(observation.coveredThroughSeq, 0);
    requireValid(observation.date <= today2, "future-observation");
    const seqs = new Set(history.map((r) => integer(r.commitSeq, 1)));
    requireValid(seqs.size === history.length && history.every((r) => r.commitSeq <= history.length), "incomplete-history");
    requireValid(observation.coveredThroughSeq === history.length, "stale-observation");
    const a = accounts.get(observation.accountId), equity = accounts.get(equityAccount);
    requireValid(a && (a.kind === "asset" || a.kind === "liability") && !a.archived && equity?.kind === "equity" && !equity.archived, "invalid-reconciliation-account");
    requireValid(!history.some((r) => r.transactionId === observation.id), "observation-id-used");
    const prior = project(history, accounts, observation.date, observation.coveredThroughSeq).get(a.id) ?? null;
    const delta = checkedPaise(BigInt(observation.observed) - BigInt(prior ?? 0));
    if (delta === 0) return { observation, prior, delta, event: null };
    const event = { id: observation.id, kind: "reconciliation", date: observation.date, amount: paise(Math.abs(delta)), debitAccount: delta > 0 ? a.id : equity.id, creditAccount: delta > 0 ? equity.id : a.id };
    post(event, accounts);
    return { observation, prior, delta, event };
  }

  // src/infrastructure/sheets-state.ts
  var headers = { Accounts: ["accountJson"], Transactions: ["id", "revision", "commitSeq", "recordedAt", "status", "eventJson"], Ledger: ["id", "revision", "lineNo", "accountId", "side", "amountPaise"], ChangeLog: ["commitSeq", "entity", "id", "revision", "action"], Operations: ["actorId", "operationId", "payloadHash", "status", "commitSeq", "revision"], Config: ["key", "value"] };
  var receiptKey = (actor, op) => JSON.stringify([actor, op]);
  function decimal(s, min = 1) {
    requireValid(typeof s === "string" && /^(0|[1-9]\d*)$/.test(s), "invalid-cell-integer");
    return integer(Number(s), min);
  }
  function decode(t, environment, extended = false) {
    const rows = (name) => {
      const r = t[name], h = headers[name];
      requireValid(r.length > 0 && JSON.stringify(r[0]) === JSON.stringify(h), "invalid-header");
      for (const v of r.slice(1)) requireValid(v.length === h.length && v.every((x) => typeof x === "string"), "invalid-row");
      return r.slice(1);
    };
    const config = rows("Config");
    requireValid(config.length === (extended ? 4 : 3) && config[0]?.[0] === "environment" && config[0]?.[1] === environment && config[1]?.[0] === "schema" && config[1]?.[1] === (extended ? "v2-finance-2" : "v2-finance-1") && config[2]?.[0] === "nextSeq" && (!extended || config[3]?.[0] === "nextConfigSeq"), "wrong-environment-or-schema");
    const nextSeq = decimal(config[2]?.[1]), accounts = accountIndex(rows("Accounts").map((r) => JSON.parse(r[0])));
    const postings = /* @__PURE__ */ new Map();
    for (const [id, rev, lineNo, account, side, amount] of rows("Ledger")) {
      const key = JSON.stringify([identifier(id), decimal(rev)]), list = postings.get(key) ?? [];
      requireValid(decimal(lineNo) === list.length + 1 && (side === "debit" || side === "credit"), "invalid-posting");
      list.push({ accountId: identifier(account), side, amount: paise(decimal(amount)) });
      postings.set(key, list);
    }
    const history = [], latest = /* @__PURE__ */ new Map();
    for (const [id, rev, seq, at, status, json2] of rows("Transactions")) {
      const transactionId = identifier(id), revision = decimal(rev), commitSeq = decimal(seq), old = latest.get(transactionId);
      requireValid(commitSeq === history.length + 1 && revision === (old?.revision ?? 0) + 1 && old?.status !== "deleted", "invalid-history");
      const meta = { transactionId, revision, commitSeq, recordedAt: timestamp(at) };
      const key = JSON.stringify([transactionId, revision]), lines = postings.get(key) ?? [];
      postings.delete(key);
      let item;
      if (status === "active") {
        const event = parseEvent(JSON.parse(json2));
        requireValid(event.id === transactionId && JSON.stringify(post(event, accounts, true)) === JSON.stringify(lines), "posting-mismatch");
        item = { ...meta, status, event, lines };
      } else {
        requireValid(status === "deleted" && old && lines.length === 0 && json2 === "", "invalid-tombstone");
        item = { ...meta, status: "deleted", lines: [] };
      }
      history.push(item);
      latest.set(transactionId, item);
    }
    requireValid(postings.size === 0 && nextSeq === history.length + 1, "invalid-cursor-or-orphan");
    validateRefunds(latest);
    const changes = rows("ChangeLog"), ops = rows("Operations");
    requireValid(changes.length === history.length && ops.length === history.length, "incomplete-commit");
    const receipts = /* @__PURE__ */ new Map();
    for (let i = 0; i < history.length; i++) {
      const r = history[i], c = changes[i], o = ops[i];
      requireValid(JSON.stringify(c) === JSON.stringify([String(r.commitSeq), "transaction", r.transactionId, String(r.revision), r.status === "deleted" ? "delete" : "upsert"]), "invalid-change");
      const actorId = identifier(o[0]), operationId = identifier(o[1]), hash = o[2], key = receiptKey(actorId, operationId);
      requireValid(/^[a-f0-9]{64}$/.test(hash) && o[3] === "committed" && decimal(o[4]) === r.commitSeq && decimal(o[5]) === r.revision && !receipts.has(key), "invalid-receipt");
      receipts.set(key, { actorId, hash, result: { status: "committed", operationId, commitSeq: r.commitSeq, revision: r.revision } });
    }
    return { accounts, history, latest, receipts, nextSeq };
  }

  // src/infrastructure/config-state.ts
  var configHeaders = ["seq", "version", "actor", "hash", "recordedAt", "journalBasis", "journalSeq", "commandJson"];
  function decodeConfig(rows, state, expectedNextSeq) {
    requireValid(JSON.stringify(rows[0]) === JSON.stringify(configHeaders), "invalid-config-header");
    const history = [], latest = /* @__PURE__ */ new Map(), receipts = /* @__PURE__ */ new Map();
    let lastBasis = 0;
    for (const row2 of rows.slice(1)) {
      requireValid(row2.length === configHeaders.length && row2.every((x) => typeof x === "string"), "invalid-config-row");
      const [s, v, a, h, at, b, j, json2] = row2;
      const seq = decimal(s), version = decimal(v), actor = identifier(a), hash = h, recordedAt = timestamp(at), journalBasis = decimal(b, 0), journalSeq = j === "" ? null : decimal(j), command = parseConfigCommand(JSON.parse(json2), state.accounts), key = configKey(command.value), rk = receiptKey(actor, command.operationId);
      requireValid(seq === history.length + 1 && version === (latest.get(key)?.version ?? 0) + 1 && command.expectedVersion === version - 1 && /^[a-f0-9]{64}$/.test(hash) && !receipts.has(rk) && journalBasis >= lastBasis && journalBasis < state.nextSeq, "invalid-config-history");
      validateConfigChange(command.value, latest);
      const value = command.value, linked = state.receipts.get(rk);
      if (value.kind === "observation") {
        requireValid(value.observation.coveredThroughSeq === journalBasis, "invalid-observation-basis");
        const plan = planReconciliation(state.history.slice(0, journalBasis), state.accounts, value.observation, value.equityAccount, value.observation.date);
        requireValid(plan.event === null === (journalSeq === null), "missing-reconciliation");
        if (plan.event) {
          requireValid(journalSeq === journalBasis + 1 && linked?.hash === hash && linked.result.commitSeq === journalSeq, "invalid-observation-receipt");
          const rev = state.history[journalSeq - 1];
          requireValid(rev?.status === "active" && JSON.stringify(rev.event) === JSON.stringify(parseEvent(plan.event)) && rev.revision === 1 && state.latest.get(rev.transactionId)?.revision === 1, "invalid-observation-journal");
        } else requireValid(!linked && !state.latest.has(value.observation.id), "observation-id-used");
      } else requireValid(journalSeq === null && !linked, "invalid-config-receipt");
      const r = { seq, version, actor, hash, command, recordedAt, journalBasis, journalSeq };
      history.push(r);
      latest.set(key, r);
      receipts.set(rk, r);
      lastBasis = journalSeq ?? journalBasis;
    }
    requireValid(expectedNextSeq === history.length + 1, "invalid-config-cursor");
    const managed = new Set(history.filter((r) => r.journalSeq !== null).map((r) => r.journalSeq));
    requireValid(state.history.every((r) => r.status !== "active" || r.event.kind !== "reconciliation" || managed.has(r.commitSeq)), "orphan-reconciliation");
    return { history, latest, receipts, nextSeq: integer(history.length + 1, 1) };
  }

  // src/infrastructure/apps-script-host.ts
  function appsScriptHost(s, config) {
    const { workbookId, environment, sheetIds, metadataSheetId } = config;
    const extended = metadataSheetId !== void 0;
    const allHeaders = extended ? { ...headers, FinancialConfig: configHeaders } : headers;
    const names = Object.keys(allHeaders);
    const layoutIds = { ...sheetIds, FinancialConfig: metadataSheetId };
    requireValid(/^[A-Za-z0-9_-]{20,}$/.test(workbookId) && /^staging-[A-Za-z0-9_-]+$/.test(environment) && Array.isArray(config.forbiddenIds) && !config.forbiddenIds.includes(workbookId), "unsafe-environment");
    const props2 = s.PropertiesService.getScriptProperties(), lock = s.LockService.getScriptLock(), key = "budget-v2-pending:" + workbookId;
    requireValid(props2.getProperty("BUDGET_V2_STAGING_ID") === workbookId && props2.getProperty("BUDGET_V2_ENVIRONMENT") === environment, "staging-not-authorised");
    requireValid(new Set(names.map((t) => layoutIds[t])).size === names.length && names.every((t) => Number.isSafeInteger(layoutIds[t]) && layoutIds[t] >= 0), "invalid-layout");
    const layout = { transactions: sheetIds.Transactions, ledger: sheetIds.Ledger, changeLog: sheetIds.ChangeLog, operations: sheetIds.Operations, config: sheetIds.Config, cursorRow: 3, cursorColumn: 1 };
    let held = false;
    const locked = () => requireValid(held, "lock-required");
    return {
      layout,
      ...metadataSheetId === void 0 ? {} : { metadataSheetId },
      lock() {
        requireValid(!held, "lock-already-held");
        held = lock.tryLock(1e4);
        return held;
      },
      unlock() {
        locked();
        held = false;
        lock.releaseLock();
      },
      read() {
        locked();
        const response = s.Sheets.Spreadsheets.get(workbookId, { ranges: names.map((t) => `'${t}'!A:${String.fromCharCode(64 + (t === "FinancialConfig" ? configHeaders : headers[t]).length)}`), includeGridData: true, fields: "spreadsheetId,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue))))" });
        requireValid(response.spreadsheetId === workbookId && Array.isArray(response.sheets), "wrong-workbook");
        const tables = {};
        for (const sh of response.sheets) {
          const tab = sh.properties?.title;
          requireValid(names.includes(tab) && !tables[tab] && sh.properties?.sheetId === layoutIds[tab] && sh.data?.length === 1, "wrong-sheet");
          const g = sh.data[0];
          requireValid((g.startRow ?? 0) === 0 && (g.startColumn ?? 0) === 0, "wrong-range");
          const width = (tab === "FinancialConfig" ? configHeaders : headers[tab]).length;
          const rows = (g.rowData ?? []).map((r) => {
            const cells = r.values ?? [];
            requireValid(cells.length <= width, "unexpected-cell");
            return Array.from({ length: width }, (_, i) => {
              const v = cells[i]?.userEnteredValue;
              if (v === void 0) return "";
              requireValid(Object.keys(v).length === 1 && typeof v.stringValue === "string", "non-text-cell");
              return v.stringValue;
            });
          });
          while (rows.length && rows[rows.length - 1].every((v) => v === "")) rows.pop();
          tables[tab] = rows;
        }
        requireValid(names.every((t) => tables[t] !== void 0), "missing-sheet");
        const state = decode(tables, environment, extended);
        return extended ? { ...state, configuration: decodeConfig(tables.FinancialConfig, state, decimal(tables.Config?.[4]?.[1])) } : state;
      },
      fence() {
        locked();
        const raw = props2.getProperty(key);
        if (raw === null) return null;
        const f = JSON.parse(raw);
        identifier(f.actor);
        identifier(f.operationId);
        requireValid(/^[a-f0-9]{64}$/.test(f.hash) && Number.isSafeInteger(f.seq) && f.seq > 0 && (f.stream === void 0 || f.stream === "configuration"), "invalid-fence");
        return f;
      },
      setFence(f) {
        locked();
        requireValid(props2.getProperty(key) === null, "pending-fence");
        props2.setProperty(key, JSON.stringify(f));
        requireValid(props2.getProperty(key) === JSON.stringify(f), "fence-not-persisted");
      },
      clearFence() {
        locked();
        props2.deleteProperty(key);
        requireValid(props2.getProperty(key) === null, "fence-not-cleared");
      },
      hash(text) {
        return s.Utilities.computeDigest(s.Utilities.DigestAlgorithm.SHA_256, text, s.Utilities.Charset.UTF_8).map((b) => (b & 255).toString(16).padStart(2, "0")).join("");
      },
      clock() {
        return (/* @__PURE__ */ new Date()).toISOString();
      },
      apply(batch) {
        locked();
        requireValid(props2.getProperty(key) !== null, "missing-fence");
        s.Sheets.Spreadsheets.batchUpdate(batch, workbookId);
      }
    };
  }

  // src/application/commands.ts
  function parseCommand(input) {
    const v = record(input), base = { operationId: identifier(v.operationId), expectedRevision: integer(v.expectedRevision, 0) };
    switch (v.kind) {
      case "save":
        keys(v, ["operationId", "expectedRevision", "kind", "event"]);
        return { ...base, kind: "save", event: parseEvent(v.event) };
      case "delete":
        keys(v, ["operationId", "expectedRevision", "kind", "transactionId"]);
        return { ...base, kind: "delete", transactionId: identifier(v.transactionId) };
      default:
        throw new ValidationError("invalid-command-kind");
    }
  }

  // src/infrastructure/sheets-batch.ts
  var row = (...values) => ({ values: values.map((stringValue) => ({ userEnteredValue: { stringValue } })) });
  var append = (sheetId, rows) => ({ appendCells: { sheetId, rows, fields: "userEnteredValue" } });
  function buildCommitBatch(layout, actorId, input, revision, receipt, payloadHash, accounts) {
    const ids = [layout.transactions, layout.ledger, layout.changeLog, layout.operations, layout.config];
    ids.forEach((id2) => integer(id2, 0));
    requireValid(new Set(ids).size === ids.length, "duplicate-sheet-id");
    integer(layout.cursorRow, 0);
    integer(layout.cursorColumn, 0);
    identifier(actorId);
    requireValid(/^[a-f0-9]{64}$/.test(payloadHash), "invalid-payload-hash");
    const cmd = parseCommand(input), id = cmd.kind === "save" ? cmd.event.id : cmd.transactionId;
    integer(revision.revision, 1);
    integer(revision.commitSeq, 1);
    const nextSeq = integer(revision.commitSeq + 1, 1);
    requireValid(revision.transactionId === id && revision.revision === cmd.expectedRevision + 1, "revision-command-mismatch");
    requireValid(receipt.status === "committed" && receipt.operationId === cmd.operationId && receipt.revision === revision.revision && receipt.commitSeq === revision.commitSeq, "receipt-mismatch");
    requireValid(typeof revision.recordedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(revision.recordedAt) && Number.isFinite(Date.parse(revision.recordedAt)) && new Date(revision.recordedAt).toISOString() === revision.recordedAt, "invalid-clock");
    let eventJson = "";
    if (cmd.kind === "save") {
      requireValid(revision.status === "active", "revision-command-mismatch");
      requireValid(JSON.stringify(parseEvent(revision.event)) === JSON.stringify(cmd.event), "event-command-mismatch");
      const expected = post(cmd.event, accounts);
      assertBalanced(revision.lines);
      requireValid(expected.length === revision.lines.length && expected.every((l, i) => {
        const a = revision.lines[i];
        return a && l.accountId === a.accountId && l.side === a.side && l.amount === a.amount;
      }), "posting-mismatch");
      eventJson = JSON.stringify(cmd.event);
    } else requireValid(revision.status === "deleted" && revision.lines.length === 0, "invalid-tombstone");
    const rev = String(revision.revision), seq = String(revision.commitSeq);
    const requests = [append(layout.transactions, [row(id, rev, seq, revision.recordedAt, revision.status, eventJson)])];
    if (revision.lines.length) requests.push(append(layout.ledger, revision.lines.map((l, i) => row(id, rev, String(i + 1), l.accountId, l.side, String(l.amount)))));
    requests.push(append(layout.changeLog, [row(seq, "transaction", id, rev, revision.status === "deleted" ? "delete" : "upsert")]));
    requests.push(append(layout.operations, [row(actorId, cmd.operationId, payloadHash, "committed", seq, rev)]));
    requests.push({ updateCells: { start: { sheetId: layout.config, rowIndex: layout.cursorRow, columnIndex: layout.cursorColumn }, rows: [row(String(nextSeq))], fields: "userEnteredValue" } });
    return { requests };
  }

  // src/infrastructure/durable-writer.ts
  var DurableWriter = class {
    constructor(host, canWrite, canReadAll) {
      this.host = host;
      this.canWrite = canWrite;
      this.canReadAll = canReadAll;
    }
    commit(actor, input) {
      let cmd;
      try {
        identifier(actor);
        cmd = parseCommand(input);
      } catch (e) {
        return { status: "rejected", operationId: "invalid", code: e instanceof ValidationError ? e.code : "invalid-command" };
      }
      const operationId = cmd.operationId, retry = (code) => ({ status: "retryable", operationId, code });
      let acquired = false;
      try {
        acquired = this.host.lock();
        if (!acquired) return retry("busy");
        const state = this.host.read();
        if (!this.canWrite(actor, cmd, state)) return { status: "rejected", operationId, code: "forbidden" };
        if (!recoverFence(this.host, state)) return retry("unresolved-commit");
        const hash = this.host.hash(JSON.stringify(cmd));
        requireValid(/^[a-f0-9]{64}$/.test(hash), "invalid-hash");
        if (state.configuration?.receipts.has(receiptKey(actor, operationId))) return { status: "rejected", operationId, code: "operation-id-reuse" };
        const id = cmd.kind === "save" ? cmd.event.id : cmd.transactionId;
        if (state.configuration && (state.configuration.latest.has(JSON.stringify(["observation", id])) || cmd.kind === "save" && cmd.event.kind === "reconciliation")) return { status: "rejected", operationId, code: "managed-reconciliation" };
        const prior = state.receipts.get(receiptKey(actor, operationId));
        if (prior) return prior.hash === hash ? { ...prior.result } : { status: "rejected", operationId, code: "operation-id-reuse" };
        let plan;
        try {
          plan = planCommit(cmd, state.latest, state.accounts, state.nextSeq, () => this.host.clock());
        } catch (e) {
          if (e instanceof ValidationError) return { status: "rejected", operationId, code: e.code };
          throw e;
        }
        if (!("next" in plan)) return plan.result;
        const batch = buildCommitBatch(this.host.layout, actor, cmd, plan.next, plan.result, hash, state.accounts);
        this.host.setFence({ actor, operationId, hash, seq: plan.next.commitSeq });
        try {
          this.host.apply(batch);
        } catch {
          const after = this.host.read();
          if (!recoverFence(this.host, after)) return retry("unresolved-commit");
          return { ...plan.result };
        }
        this.host.clearFence();
        return { ...plan.result };
      } catch {
        return retry("storage-unavailable");
      } finally {
        if (acquired) this.host.unlock();
      }
    }
    /** Owner-only feed until scoped auth/visibility and revocation are implemented. */
    pull(actor, cursor, limit) {
      let acquired = false;
      try {
        identifier(actor);
        integer(cursor, 0);
        integer(limit, 1);
        requireValid(limit <= 200, "invalid-limit");
        if (!this.canReadAll(actor)) return { status: "rejected", code: "forbidden" };
        acquired = this.host.lock();
        if (!acquired) return { status: "retryable", code: "busy" };
        const state = this.host.read();
        if (!recoverFence(this.host, state)) return { status: "retryable", code: "unresolved-commit" };
        if (cursor >= state.nextSeq) return { status: "rejected", code: "cursor-ahead" };
        const changes = state.history.slice(cursor, cursor + limit), nextCursor = cursor + changes.length;
        return { status: "ok", changes, nextCursor, hasMore: nextCursor < state.nextSeq - 1 };
      } catch {
        return { status: "retryable", code: "storage-unavailable" };
      } finally {
        if (acquired) this.host.unlock();
      }
    }
  };
  function recoverFence(host, state) {
    const pending = host.fence();
    if (!pending) return true;
    const key = receiptKey(pending.actor, pending.operationId);
    if (pending.stream === "configuration") {
      const r = state.configuration?.receipts.get(key);
      if (!r || r.hash !== pending.hash || r.seq !== pending.seq) return false;
    } else {
      const r = state.receipts.get(key);
      if (!r || r.hash !== pending.hash || r.result.commitSeq !== pending.seq) return false;
    }
    host.clearFence();
    return true;
  }

  // src/domain/card-statements.ts
  function dayParts(date2) {
    calendarDate(date2);
    return [Number(date2.slice(0, 4)), Number(date2.slice(5, 7)), Number(date2.slice(8, 10))];
  }
  function addDays(date2, days) {
    const [y, m, d] = dayParts(date2), t = /* @__PURE__ */ new Date(0);
    t.setUTCFullYear(y, m - 1, d);
    t.setUTCDate(t.getUTCDate() + days);
    return calendarDate(t.toISOString().slice(0, 10));
  }
  function allocate(windows, movements, date2) {
    const billed = /* @__PURE__ */ new Map();
    let pool = BigInt(0);
    for (const m of movements) if (m.date <= date2) {
      if (m.statementId === null) pool -= m.amount;
      else billed.set(m.statementId, (billed.get(m.statementId) ?? BigInt(0)) + m.amount);
    }
    for (const amount of billed.values()) if (amount < BigInt(0)) pool -= amount;
    const rows = windows.map((w) => {
      const amount = billed.get(w.id) ?? BigInt(0), paid = amount > BigInt(0) ? pool < amount ? pool : amount : BigInt(0);
      pool -= paid;
      return { window: w, billed: amount, paid, left: amount > BigInt(0) ? amount - paid : BigInt(0) };
    });
    return { rows, credit: pool };
  }
  function cardReport(history, accounts, cardId, windows, assignments, asOf, cutoff = Number.MAX_SAFE_INTEGER) {
    calendarDate(asOf);
    integer(cutoff, 0);
    const card = accounts.get(identifier(cardId));
    requireValid(card?.kind === "liability" && card.purpose === "card", "not-card-account");
    const ordered = [...windows].sort((a, b) => a.statementDate.localeCompare(b.statementDate)), byId = /* @__PURE__ */ new Map();
    let previous;
    for (const w of ordered) {
      identifier(w.id);
      calendarDate(w.start);
      calendarDate(w.statementDate);
      calendarDate(w.dueDate);
      integer(w.ruleVersion, 1);
      requireValid(!byId.has(w.id) && w.start <= w.statementDate && w.dueDate > w.statementDate && (!previous || w.start === addDays(previous.statementDate, 1)), "invalid-statement-windows");
      byId.set(w.id, w);
      previous = w;
    }
    const assigned = /* @__PURE__ */ new Map();
    for (const a of assignments) {
      identifier(a.transactionId);
      requireValid(byId.has(a.statementId) && !assigned.has(a.transactionId), "invalid-statement-assignment");
      assigned.set(a.transactionId, a.statementId);
    }
    const movements = [];
    let debt = BigInt(0);
    for (const r of activeAsOf(history, asOf, cutoff)) {
      const expected = post(r.event, accounts, true);
      requireValid(expected.length === r.lines.length && expected.every((l, i) => {
        const a = r.lines[i];
        return a && a.accountId === l.accountId && a.side === l.side && a.amount === l.amount;
      }), "posting-mismatch");
      const line = r.lines.find((l) => l.accountId === cardId);
      if (!line) continue;
      const amount = BigInt(line.amount) * (line.side === "credit" ? BigInt(1) : -BigInt(1));
      debt += amount;
      const e = r.event;
      let statementId = null, adjustment = false;
      if (e.kind === "card-payment") {
        requireValid(amount < BigInt(0) && !assigned.has(e.id), "invalid-card-payment");
      } else if (e.kind === "expense" || e.kind === "refund") {
        requireValid(!assigned.has(e.id), "unexpected-statement-assignment");
        const w = ordered.find((w2) => w2.start <= e.date && e.date <= w2.statementDate);
        requireValid(w, "missing-statement-window");
        statementId = w.id;
      } else if (e.kind === "reconciliation") {
        const id = assigned.get(e.id);
        requireValid(id && byId.has(id), "unassigned-card-adjustment");
        statementId = id;
        adjustment = true;
      } else requireValid(false, "unsupported-card-movement");
      movements.push({ date: e.date, amount, statementId, adjustment });
    }
    const current = allocate(ordered, movements, asOf);
    let dueNow = BigInt(0), upcoming = BigInt(0);
    const rows = current.rows.filter((r) => r.window.start <= asOf || r.billed !== BigInt(0)).map((r) => {
      const w = r.window, closed = w.statementDate < asOf;
      if (closed) dueNow += r.left;
      else upcoming += r.left;
      let onTime = null;
      if (closed && r.billed > BigInt(0) && r.left === BigInt(0)) {
        const deadline = w.dueDate < asOf ? w.dueDate : asOf;
        const lateAdjustment = movements.some((m) => m.adjustment && m.date > deadline && m.statementId !== null && byId.get(m.statementId).statementDate <= w.statementDate);
        if (!lateAdjustment) {
          const then = allocate(ordered, movements, deadline).rows.find((x) => x.window.id === w.id);
          onTime = then.left === BigInt(0) && then.billed === r.billed;
        }
      }
      const status = !closed ? "upcoming" : r.billed <= BigInt(0) ? "nothing-to-pay" : r.left === BigInt(0) ? onTime === null ? "paid-timing-unknown" : onTime ? "paid" : "paid-late" : w.dueDate < asOf ? "overdue" : w.dueDate === asOf ? "due-today" : "outstanding";
      return { ...w, billed: checkedPaise(r.billed), paid: checkedPaise(r.paid), outstanding: checkedPaise(r.left), closed, onTime, status };
    });
    requireValid(dueNow + upcoming - current.credit === debt, "card-ledger-mismatch");
    return { cardId, asOf, cutoff, statements: rows, dueNow: checkedPaise(dueNow), upcoming: checkedPaise(upcoming), credit: checkedPaise(current.credit), owed: checkedPaise(debt) };
  }

  // src/domain/reminders.ts
  var reminderPolicy = { hours: [9, 15, 21], leadHours: 72, overdueDays: 45 };
  function planCardReminders(input) {
    const { history, accounts, cardId, windows, assignments, recipientId, nowMs, states, alreadyAttempted } = input;
    identifier(recipientId);
    integer(nowMs, 0);
    const local = new Date(nowMs + 330 * 6e4), asOf = calendarDate(local.toISOString().slice(0, 10)), hour = local.getUTCHours();
    const slotHour = [...reminderPolicy.hours].reverse().find((h) => h <= hour);
    if (slotHour === void 0) return [];
    const slot = asOf + "T" + String(slotHour).padStart(2, "0");
    requireValid(windows.some((w) => w.start <= asOf && w.statementDate >= asOf), "missing-current-statement");
    const report = cardReport(history, accounts, cardId, windows, assignments, asOf), byKey = /* @__PURE__ */ new Map();
    for (const s of states) {
      requireValid(typeof s.key === "string" && !byKey.has(s.key) && typeof s.dismissed === "boolean" && typeof s.done === "boolean", "invalid-reminder-state");
      if (s.snoozeUntil !== null) integer(s.snoozeUntil, 0);
      byKey.set(s.key, s);
    }
    const result = [];
    for (const statement of report.statements) {
      if (!statement.closed || statement.outstanding <= 0) continue;
      const dueMs = Date.parse(statement.dueDate + "T23:59:59+05:30"), left = dueMs - nowMs;
      if (left > reminderPolicy.leadHours * 36e5 || left < -reminderPolicy.overdueDays * 864e5) continue;
      const reminderKey2 = JSON.stringify([cardId, statement.id, statement.dueDate, recipientId]), state = byKey.get(reminderKey2);
      if (state?.dismissed || state?.done || (state?.snoozeUntil ?? 0) > nowMs) continue;
      const key = JSON.stringify([reminderKey2, slot, "push"]);
      if (alreadyAttempted.has(key)) continue;
      result.push({ key, reminderKey: reminderKey2, recipientId, due: statement.dueDate, slot });
    }
    return result;
  }

  // src/infrastructure/config-writer.ts
  var ack = (r) => ({ status: "committed", operationId: r.command.operationId, seq: r.seq, version: r.version, journalSeq: r.journalSeq });
  var ConfigWriter = class {
    constructor(host, allowed, today2) {
      this.host = host;
      this.allowed = allowed;
      this.today = today2;
    }
    commit(actor, input) {
      let operationId = "invalid", held = false;
      const retry = (code) => ({ status: "retryable", operationId, code });
      try {
        identifier(actor);
        if (!this.allowed(actor)) return { status: "rejected", operationId, code: "forbidden" };
        held = this.host.lock();
        if (!held) return retry("busy");
        const state = this.host.read(), config = state.configuration, id = this.host.metadataSheetId;
        requireValid(config && id !== void 0, "configuration-unavailable");
        let cmd;
        try {
          cmd = parseConfigCommand(input, state.accounts);
          operationId = cmd.operationId;
        } catch (e) {
          return { status: "rejected", operationId, code: e instanceof ValidationError ? e.code : "invalid-config" };
        }
        if (!recoverFence(this.host, state)) return retry("unresolved-commit");
        const hash = this.host.hash(JSON.stringify(cmd));
        requireValid(/^[a-f0-9]{64}$/.test(hash), "invalid-hash");
        const k = receiptKey(actor, operationId), prior = config.receipts.get(k);
        if (prior) return prior.hash === hash ? ack(prior) : { status: "rejected", operationId, code: "operation-id-reuse" };
        if (state.receipts.has(k)) return { status: "rejected", operationId, code: "operation-id-reuse" };
        const currentVersion = config.latest.get(configKey(cmd.value))?.version ?? 0;
        if (cmd.expectedVersion !== currentVersion) return { status: "conflict", operationId, currentVersion };
        const seq = integer(config.nextSeq, 1), version = integer(currentVersion + 1, 1), recordedAt = timestamp(this.host.clock()), journalBasis = state.nextSeq - 1;
        let journalSeq = null;
        const requests = [];
        try {
          validateConfigChange(cmd.value, config.latest);
          if (cmd.value.kind === "reminder-state" || cmd.value.kind === "reminder-intent") {
            const v = cmd.value;
            requireValid(v.identity.recipientId === actor, "recipient-forbidden");
            if (v.kind === "reminder-intent") {
              const i = v.identity;
              const candidates = planCardReminders({ ...cardConfig(config.history, i.cardId), ...reminderConfig(config.history, actor), history: state.history, accounts: state.accounts, cardId: i.cardId, recipientId: actor, nowMs: Date.parse(recordedAt) });
              requireValid(candidates.some((c) => c.key === intentKey(i, v.slot)), "reminder-not-eligible");
            }
          }
          if (cmd.value.kind === "observation") {
            const v = cmd.value;
            const plan = planReconciliation(state.history, state.accounts, v.observation, v.equityAccount, this.today());
            if (plan.event) {
              const command = { kind: "save", event: plan.event, operationId, expectedRevision: 0 };
              const p = planCommit(command, state.latest, state.accounts, state.nextSeq, () => recordedAt);
              requireValid("next" in p, "reconciliation-conflict");
              requests.push(...buildCommitBatch(this.host.layout, actor, command, p.next, p.result, hash, state.accounts).requests);
              journalSeq = p.next.commitSeq;
            }
          }
        } catch (e) {
          return { status: "rejected", operationId, code: e instanceof ValidationError ? e.code : "invalid-config" };
        }
        const revision = { seq, version, actor, hash, command: cmd, recordedAt, journalBasis, journalSeq };
        requests.push(append(id, [row(String(seq), String(version), actor, hash, recordedAt, String(journalBasis), journalSeq === null ? "" : String(journalSeq), JSON.stringify(cmd))]));
        requests.push({ updateCells: { start: { sheetId: this.host.layout.config, rowIndex: 4, columnIndex: 1 }, rows: [row(String(integer(seq + 1, 1)))], fields: "userEnteredValue" } });
        this.host.setFence({ actor, operationId, hash, seq, stream: "configuration" });
        try {
          this.host.apply({ requests });
        } catch {
          if (!recoverFence(this.host, this.host.read())) return retry("unresolved-commit");
          return ack(revision);
        }
        this.host.clearFence();
        return ack(revision);
      } catch {
        return retry("storage-unavailable");
      } finally {
        if (held) this.host.unlock();
      }
    }
    pull(actor, cursor, limit) {
      let held = false;
      try {
        identifier(actor);
        integer(cursor, 0);
        integer(limit, 1);
        requireValid(limit <= 200, "invalid-limit");
        if (!this.allowed(actor)) return { status: "rejected", code: "forbidden" };
        held = this.host.lock();
        if (!held) return { status: "retryable", code: "busy" };
        const state = this.host.read(), config = state.configuration;
        requireValid(config, "configuration-unavailable");
        if (!recoverFence(this.host, state)) return { status: "retryable", code: "unresolved-commit" };
        if (cursor >= config.nextSeq) return { status: "rejected", code: "cursor-ahead" };
        const changes = config.history.slice(cursor, cursor + limit), nextCursor = cursor + changes.length;
        return { status: "ok", changes, nextCursor, hasMore: nextCursor < config.nextSeq - 1 };
      } catch {
        return { status: "retryable", code: "storage-unavailable" };
      } finally {
        if (held) this.host.unlock();
      }
    }
  };

  // src/apps-script/protocol.ts
  var token = (v, code) => {
    requireValid(typeof v === "string" && /^[a-f0-9]{64}$/.test(v), code);
    return v;
  };
  var email = (v) => {
    requireValid(typeof v === "string", "invalid-email");
    const s = v.trim().toLowerCase();
    requireValid(s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), "invalid-email");
    return s;
  };
  function parseApiRequest(input) {
    const v = record(input);
    requireValid(typeof v.action === "string", "invalid-action");
    switch (v.action) {
      case "requestLogin":
        keys(v, ["action", "email"]);
        return { action: v.action, email: email(v.email) };
      case "consumeLogin":
        keys(v, ["action", "token"]);
        return { action: v.action, token: token(v.token, "invalid-login-code") };
      case "logout":
      case "health":
        keys(v, ["action", "session"]);
        return { action: v.action, session: token(v.session, "invalid-session") };
      case "commit":
      case "configCommit":
        keys(v, ["action", "session", "command"]);
        return { action: v.action, session: token(v.session, "invalid-session"), command: record(v.command) };
      case "pull":
      case "configPull": {
        keys(v, ["action", "session", "cursor", "limit"]);
        const cursor = integer(v.cursor, 0), limit = integer(v.limit, 1);
        requireValid(limit <= 200, "invalid-limit");
        return { action: v.action, session: token(v.session, "invalid-session"), cursor, limit };
      }
      case "snapshot": {
        keys(v, ["action", "session", "journalCursor", "configCursor", "limit"]);
        const journalCursor = integer(v.journalCursor, 0), configCursor = integer(v.configCursor, 0), limit = integer(v.limit, 1);
        requireValid(limit <= 200, "invalid-limit");
        return { action: v.action, session: token(v.session, "invalid-session"), journalCursor, configCursor, limit };
      }
      default:
        throw new ValidationError("invalid-action");
    }
  }

  // src/apps-script/main.ts
  var FORBIDDEN_HASHES = /* @__PURE__ */ new Set([
    "8e33bfb8e58772a9bc44839f70cd61079717f62cdb78dcbb662de0da23e44d6e",
    "d3b58c8259137ca4e739a5d0fce03d900a366b8ed46126a4ad53879b9e0872f5",
    "32eefbd0949d9c60ba1ffdfac1fa7324e70977b1bc3c96f04a58077ce6f8badb",
    "6e3ecf79fd70ddd7e64de039d550a58a20b4fd29748f934cf5b056ed897a8693"
  ]);
  var TABS = ["Accounts", "Transactions", "Ledger", "ChangeLog", "Operations", "Config", "FinancialConfig"];
  var ACTOR = "owner";
  var LOGIN_TTL = 10 * 60 * 1e3;
  var SESSION_TTL = 30 * 24 * 60 * 60 * 1e3;
  var props = () => PropertiesService.getScriptProperties();
  var hex = (a) => a.map((n) => (n < 0 ? n + 256 : n).toString(16).padStart(2, "0")).join("");
  var sha256 = (s) => hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
  var json = (v) => ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);
  var prop = (k) => {
    const v = props().getProperty(k);
    requireValid(v !== null && v.length > 0, "staging-not-configured");
    return v;
  };
  function runtimeConfig() {
    const p = props(), workbookId = prop("BUDGET_V2_STAGING_ID"), environment = prop("BUDGET_V2_ENVIRONMENT");
    const allSheetIds = JSON.parse(prop("BUDGET_V2_SHEET_IDS"));
    const sheetId = (name) => {
      const value = allSheetIds[name];
      requireValid(Number.isSafeInteger(value), "invalid-staging-sheet-id");
      return value;
    };
    const sheetIds = { Accounts: sheetId("Accounts"), Transactions: sheetId("Transactions"), Ledger: sheetId("Ledger"), ChangeLog: sheetId("ChangeLog"), Operations: sheetId("Operations"), Config: sheetId("Config") };
    const metadataSheetId = Number(prop("BUDGET_V2_METADATA_SHEET_ID"));
    const forbiddenIds = JSON.parse(p.getProperty("BUDGET_V2_FORBIDDEN_IDS") || "[]");
    requireValid(/^staging-[A-Za-z0-9_-]+$/.test(environment) && Number.isSafeInteger(metadataSheetId) && Array.isArray(forbiddenIds) && !FORBIDDEN_HASHES.has(sha256(workbookId)) && metadataSheetId === allSheetIds.FinancialConfig && Object.keys(allSheetIds).length === TABS.length && TABS.every((t) => Number.isSafeInteger(allSheetIds[t])) && new Set(Object.values(allSheetIds)).size === TABS.length && prop("BUDGET_V2_SCHEMA") === "v2-finance-2", "invalid-staging-properties");
    return { workbookId, environment, forbiddenIds, sheetIds, metadataSheetId };
  }
  function createHost() {
    return appsScriptHost({ LockService, PropertiesService, Sheets, Utilities }, runtimeConfig());
  }
  function today() {
    return calendarDate(Utilities.formatDate(/* @__PURE__ */ new Date(), prop("BUDGET_V2_TIME_ZONE"), "yyyy-MM-dd"));
  }
  function readState(host) {
    const acquired = host.lock();
    requireValid(acquired, "busy");
    try {
      const state = host.read();
      requireValid(recoverFence(host, state), "unresolved-commit");
      return state;
    } finally {
      host.unlock();
    }
  }
  function snapshot(host, journalCursor, configCursor, limit) {
    const acquired = host.lock();
    requireValid(acquired, "busy");
    try {
      const state = host.read(), config = state.configuration;
      requireValid(config, "configuration-unavailable");
      requireValid(recoverFence(host, state), "unresolved-commit");
      const j = state.history.length, c = config.history.length;
      requireValid(journalCursor <= j && configCursor <= c, "cursor-ahead");
      const journalChanges = state.history.slice(journalCursor, journalCursor + limit), configChanges = config.history.slice(configCursor, configCursor + limit);
      return { status: "ok", basis: { journalSeq: j, configSeq: c }, accounts: [...state.accounts.values()], journal: { changes: journalChanges, nextCursor: journalCursor + journalChanges.length, hasMore: journalCursor + journalChanges.length < j }, configuration: { changes: configChanges, nextCursor: configCursor + configChanges.length, hasMore: configCursor + configChanges.length < c } };
    } finally {
      host.unlock();
    }
  }
  function statusPayload() {
    const c = runtimeConfig(), state = readState(createHost()), p = props();
    return { ok: true, environment: c.environment, schema: p.getProperty("BUDGET_V2_SCHEMA"), timeZone: p.getProperty("BUDGET_V2_TIME_ZONE"), accountCount: state.accounts.size, journalRevisions: state.history.length, configurationRevisions: state.configuration?.history.length ?? 0, journalCursor: state.nextSeq - 1, configurationCursor: (state.configuration?.nextSeq ?? 1) - 1, configured: true };
  }
  function setupBudgetV2Staging() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    requireValid(ss, "open-staging-spreadsheet-first");
    const id = ss.getId();
    requireValid(!FORBIDDEN_HASHES.has(sha256(id)), "production-or-backup-workbook-forbidden");
    const sheets = ss.getSheets(), names = sheets.map((s) => s.getName());
    requireValid(names.length === TABS.length && TABS.every((n) => names.includes(n)), "unexpected-staging-tabs");
    const byName = new Map(sheets.map((s) => [s.getName(), s])), config = byName.get("Config");
    requireValid(config, "missing-config-tab");
    const rows = config.getRange("A1:B5").getDisplayValues();
    requireValid(rows[0]?.[0] === "key" && rows[0]?.[1] === "value" && rows[1]?.[0] === "environment" && /^staging-[A-Za-z0-9_-]+$/.test(rows[1]?.[1] ?? "") && rows[2]?.[0] === "schema" && rows[2]?.[1] === "v2-finance-2" && rows[3]?.[0] === "nextSeq" && rows[3]?.[1] === "1" && rows[4]?.[0] === "nextConfigSeq" && rows[4]?.[1] === "1" && config.getLastRow() === 5, "invalid-staging-config");
    const zone = ss.getSpreadsheetTimeZone();
    requireValid(zone === "Asia/Calcutta" || zone === "Asia/Kolkata", "wrong-staging-time-zone");
    const accountSheet = byName.get("Accounts");
    requireValid(accountSheet && accountSheet.getLastRow() === 15, "invalid-synthetic-account-count");
    const accountRows = accountSheet.getRange("A2:A15").getDisplayValues();
    requireValid(accountRows.every((r) => {
      try {
        const account = JSON.parse(r[0] ?? "null");
        return typeof account?.name === "string" && account.name.includes("(synthetic)");
      } catch {
        return false;
      }
    }), "non-synthetic-account-catalogue");
    for (const name of ["Transactions", "Ledger", "ChangeLog", "Operations", "FinancialConfig"]) requireValid(byName.get(name)?.getLastRow() === 1, "staging-workbook-not-empty");
    const owner = (Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail()).trim().toLowerCase();
    requireValid(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner), "owner-email-unavailable");
    const environment = rows[1]?.[1] ?? "", p = props();
    requireValid(!p.getProperty("BUDGET_V2_STAGING_ID") || p.getProperty("BUDGET_V2_STAGING_ID") === id, "staging-workbook-already-pinned");
    requireValid(!p.getProperty("BUDGET_V2_OWNER_EMAIL") || p.getProperty("BUDGET_V2_OWNER_EMAIL") === owner, "staging-owner-mismatch");
    requireValid(!p.getProperty("BUDGET_V2_ENVIRONMENT") || p.getProperty("BUDGET_V2_ENVIRONMENT") === environment, "staging-environment-mismatch");
    const sheetIds = {};
    for (const s of sheets) sheetIds[s.getName()] = s.getSheetId();
    p.setProperty("BUDGET_V2_STAGING_ID", id);
    p.setProperty("BUDGET_V2_ENVIRONMENT", environment);
    p.setProperty("BUDGET_V2_SHEET_IDS", JSON.stringify(sheetIds));
    p.setProperty("BUDGET_V2_METADATA_SHEET_ID", String(sheetIds.FinancialConfig));
    p.setProperty("BUDGET_V2_OWNER_EMAIL", owner);
    p.setProperty("BUDGET_V2_FORBIDDEN_IDS", p.getProperty("BUDGET_V2_FORBIDDEN_IDS") || "[]");
    p.setProperty("BUDGET_V2_SCHEMA", "v2-finance-2");
    p.setProperty("BUDGET_V2_TIME_ZONE", zone);
    p.setProperty("BUDGET_V2_E2E_DATE", p.getProperty("BUDGET_V2_E2E_DATE") || Utilities.formatDate(/* @__PURE__ */ new Date(), zone, "yyyy-MM-dd"));
    p.setProperty("BUDGET_V2_CONFIGURED_AT", (/* @__PURE__ */ new Date()).toISOString());
    return { ok: true, environment, schema: "v2-finance-2", timeZone: zone, tabs: TABS, ownerConfigured: true, knownProductionAndBackupWorkbooksRejected: true };
  }
  function getStagingStatus() {
    return statusPayload();
  }
  function newToken() {
    return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "").toLowerCase();
  }
  function requestLogin(email2) {
    const p = props(), owner = prop("BUDGET_V2_OWNER_EMAIL");
    if (email2.trim().toLowerCase() !== owner) return { ok: true, sent: true };
    const now = Date.now(), key = "BUDGET_V2_LOGIN_RATE", raw = p.getProperty(key), rate = raw ? JSON.parse(raw) : { count: 0, windowStart: now };
    if (now - rate.windowStart > 60 * 60 * 1e3) {
      rate.count = 0;
      rate.windowStart = now;
    }
    if (rate.count >= 5) return { ok: true, sent: true };
    rate.count++;
    p.setProperty(key, JSON.stringify(rate));
    const code = newToken(), codeKey = "BUDGET_V2_LOGIN:" + code;
    p.setProperty(codeKey, JSON.stringify({ email: owner, expiresAt: now + LOGIN_TTL }));
    try {
      MailApp.sendEmail({ to: owner, subject: "Budget V2 staging sign-in code", body: "Your Budget V2 staging sign-in code is:\n\n" + code + "\n\nIt expires in 10 minutes." });
    } catch {
      p.deleteProperty(codeKey);
      throw new ValidationError("login-delivery-failed");
    }
    return { ok: true, sent: true };
  }
  function consumeLogin(code) {
    const p = props(), key = "BUDGET_V2_LOGIN:" + code, raw = p.getProperty(key);
    if (!raw) throw new ValidationError("invalid-login-code");
    p.deleteProperty(key);
    const data = JSON.parse(raw), owner = prop("BUDGET_V2_OWNER_EMAIL");
    requireValid(data.email === owner && Number.isSafeInteger(data.expiresAt) && data.expiresAt > Date.now(), "expired-login-code");
    const session = newToken(), expiresAt = Date.now() + SESSION_TTL;
    p.setProperty("BUDGET_V2_SESSION:" + session, JSON.stringify({ email: owner, expiresAt }));
    return { ok: true, session, expiresAt };
  }
  function authenticate(session) {
    const p = props(), key = "BUDGET_V2_SESSION:" + session, raw = p.getProperty(key);
    if (!raw) throw new ValidationError("signed-out");
    const data = JSON.parse(raw), owner = prop("BUDGET_V2_OWNER_EMAIL");
    if (data.email !== owner || !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= Date.now()) {
      p.deleteProperty(key);
      throw new ValidationError("signed-out");
    }
    return ACTOR;
  }
  function writer(host) {
    return new DurableWriter(host, (a) => a === ACTOR, (a) => a === ACTOR);
  }
  function configWriter(host) {
    return new ConfigWriter(host, (a) => a === ACTOR, () => today());
  }
  function dispatch(req) {
    if (req.action === "requestLogin") return requestLogin(req.email);
    if (req.action === "consumeLogin") return consumeLogin(req.token);
    const actor = authenticate(req.session);
    if (req.action === "logout") {
      props().deleteProperty("BUDGET_V2_SESSION:" + req.session);
      return { ok: true };
    }
    if (req.action === "health") return statusPayload();
    const host = createHost();
    switch (req.action) {
      case "commit":
        return { ok: true, result: writer(host).commit(actor, req.command) };
      case "configCommit":
        return { ok: true, result: configWriter(host).commit(actor, req.command) };
      case "pull":
        return { ok: true, result: writer(host).pull(actor, req.cursor, req.limit) };
      case "configPull":
        return { ok: true, result: configWriter(host).pull(actor, req.cursor, req.limit) };
      case "snapshot":
        return { ok: true, result: snapshot(host, req.journalCursor, req.configCursor, req.limit) };
      default:
        throw new ValidationError("invalid-action");
    }
  }
  function errorCode(error) {
    return error instanceof ValidationError ? error.code : "internal-error";
  }
  function doPost(e) {
    const raw = e?.postData?.contents;
    if (!raw || raw.length > 6e4) return json({ ok: false, error: "invalid-request" });
    try {
      return json(dispatch(parseApiRequest(JSON.parse(raw))));
    } catch (error) {
      return json({ ok: false, error: errorCode(error) });
    }
  }
  function doGet() {
    return json({ ok: true, service: "budget-v2-staging", status: "available" });
  }
  function shiftDate(date2, days) {
    const y = Number(date2.slice(0, 4)), m = Number(date2.slice(5, 7)), d = Number(date2.slice(8, 10));
    return calendarDate(new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10));
  }
  function check(results, name, condition, detail) {
    results.push({ name, ok: condition, ...detail === void 0 ? {} : { detail } });
    requireValid(condition, "e2e-" + name.replace(/[^a-z0-9]+/gi, "-").toLowerCase());
  }
  function commitEvent(w, command) {
    const r = w.commit(ACTOR, command);
    requireValid(r.status === "committed", r.status === "rejected" || r.status === "retryable" ? r.code : "unexpected-conflict");
    return r;
  }
  function commitConfig(w, command) {
    const r = w.commit(ACTOR, command);
    requireValid(r.status === "committed", r.status === "rejected" || r.status === "retryable" ? r.code : "unexpected-conflict");
    return r;
  }
  function runStagingAcceptance() {
    const results = [];
    try {
      const testDate = calendarDate(prop("BUDGET_V2_E2E_DATE")), testClock = testDate + "T09:30:00.000Z", base = createHost(), host = { ...base, clock: () => testClock };
      const w = writer(host), cw = configWriter(host), period = { id: "e2e-" + testDate, start: shiftDate(testDate, -30), end: shiftDate(testDate, 30) };
      const status = statusPayload();
      check(results, "staging schema and workbook pin", status.ok && status.schema === "v2-finance-2" && status.environment.startsWith("staging-"), { environment: status.environment, schema: status.schema });
      const allocations = [
        { accountId: "expense-food", group: "Variable", unplanned: false, amount: 3e5 },
        { accountId: "expense-housing", group: "Fixed", unplanned: false, amount: 1e6 },
        { accountId: "expense-transport", group: "Variable", unplanned: false, amount: 2e5 },
        { accountId: "expense-health", group: "Sinking", unplanned: false, amount: 1e5 },
        { accountId: "expense-shopping", group: "Discretionary", unplanned: false, amount: 1e6 },
        { accountId: "expense-discretionary", group: "Discretionary", unplanned: true, amount: 0 }
      ];
      const budget = { operationId: "e2e-budget", expectedVersion: 0, value: { kind: "budget", snapshot: { period, allocations } } };
      const b1 = commitConfig(cw, budget), b2 = commitConfig(cw, budget);
      check(results, "versioned budget and persistent idempotency", JSON.stringify(b1) === JSON.stringify(b2), { version: b1.version });
      const known = shiftDate(testDate, -60);
      for (const [accountId, liquid] of [["bank-main", true], ["cash-wallet", true], ["investment-portfolio", false], ["card-primary", false]])
        commitConfig(cw, { operationId: "e2e-policy-" + accountId, expectedVersion: 0, value: { kind: "wealth-policy", effectiveFrom: known, policy: { accountId, counted: true, liquid, knownFrom: known } } });
      const closed = { id: "e2e-card-closed", start: shiftDate(testDate, -30), statementDate: shiftDate(testDate, -1), dueDate: shiftDate(testDate, 1), ruleVersion: 1 };
      const open = { id: "e2e-card-open", start: testDate, statementDate: shiftDate(testDate, 6), dueDate: shiftDate(testDate, 21), ruleVersion: 1 };
      commitConfig(cw, { operationId: "e2e-window-closed", expectedVersion: 0, value: { kind: "card-window", cardId: "card-primary", window: closed } });
      commitConfig(cw, { operationId: "e2e-window-open", expectedVersion: 0, value: { kind: "card-window", cardId: "card-primary", window: open } });
      const openingCmd = { operationId: "e2e-opening-bank", expectedVersion: 0, value: { kind: "observation", equityAccount: "equity-opening", observation: { id: "e2e-opening-bank", accountId: "bank-main", date: shiftDate(testDate, -2), capturedAt: testClock, coveredThroughSeq: 0, observed: 1e7 } } };
      const opening = commitConfig(cw, openingCmd), openingAgain = commitConfig(cw, openingCmd);
      check(results, "opening balance observation creates one balanced journal event", opening.journalSeq === 1 && JSON.stringify(opening) === JSON.stringify(openingAgain), { journalSeq: opening.journalSeq });
      const events = [
        { operationId: "e2e-income", expectedRevision: 0, kind: "save", event: { id: "e2e-income", kind: "income", date: testDate, amount: 5e6, categoryAccount: "income-salary", receivingAccount: "bank-main" } },
        { operationId: "e2e-bank-expense", expectedRevision: 0, kind: "save", event: { id: "e2e-bank-expense", kind: "expense", date: testDate, amount: 1e5, categoryAccount: "expense-food", fundingAccount: "bank-main" } },
        { operationId: "e2e-cash-transfer", expectedRevision: 0, kind: "save", event: { id: "e2e-cash-transfer", kind: "transfer", date: testDate, amount: 2e5, sourceAccount: "bank-main", destinationAccount: "cash-wallet" } },
        { operationId: "e2e-investment-transfer", expectedRevision: 0, kind: "save", event: { id: "e2e-investment-transfer", kind: "transfer", date: testDate, amount: 1e6, sourceAccount: "bank-main", destinationAccount: "investment-portfolio" } },
        { operationId: "e2e-card-purchase-closed", expectedRevision: 0, kind: "save", event: { id: "e2e-card-purchase-closed", kind: "expense", date: shiftDate(testDate, -2), amount: 5e5, categoryAccount: "expense-shopping", fundingAccount: "card-primary" } },
        { operationId: "e2e-card-refund", expectedRevision: 0, kind: "save", event: { id: "e2e-card-refund", kind: "refund", date: shiftDate(testDate, -1), amount: 5e4, categoryAccount: "expense-shopping", fundingAccount: "card-primary", linkedTxnId: "e2e-card-purchase-closed" } },
        { operationId: "e2e-card-partial-payment", expectedRevision: 0, kind: "save", event: { id: "e2e-card-partial-payment", kind: "card-payment", date: testDate, amount: 1e5, cardAccount: "card-primary", payingAccount: "bank-main" } },
        { operationId: "e2e-card-purchase-open", expectedRevision: 0, kind: "save", event: { id: "e2e-card-purchase-open", kind: "expense", date: testDate, amount: 1e5, categoryAccount: "expense-shopping", fundingAccount: "card-primary" } },
        { operationId: "e2e-formula-safe", expectedRevision: 0, kind: "save", event: { id: "e2e-formula-safe", kind: "expense", date: testDate, amount: 100, categoryAccount: "expense-discretionary", fundingAccount: "bank-main", note: '=HYPERLINK("https://example.invalid","not executed")' } }
      ];
      let bankExpense = null;
      for (const cmd of events) {
        const r = commitEvent(w, cmd);
        if (cmd.operationId === "e2e-bank-expense") bankExpense = r;
      }
      const duplicate = commitEvent(w, events[1]);
      check(results, "financial event retry is idempotent", JSON.stringify(bankExpense) === JSON.stringify(duplicate));
      const changed = events[1];
      const reuse = w.commit(ACTOR, { ...changed, event: { ...changed.event, amount: changed.event.amount + 1 } });
      check(results, "same operation ID with changed payload is rejected", reuse.status === "rejected" && reuse.code === "operation-id-reuse");
      let state = readState(host), cc = cardConfig(state.configuration.history, "card-primary");
      const before = cardReport(state.history, state.accounts, "card-primary", cc.windows, cc.assignments, testDate), closedRow = before.statements.find((x) => x.id === closed.id);
      check(results, "card statement nets refund and partial payment", closedRow?.outstanding === 35e4 && before.owed === 45e4, { closedOutstanding: closedRow?.outstanding, totalOwed: before.owed });
      const rc = reminderConfig(state.configuration.history, ACTOR), planned = planCardReminders({ history: state.history, accounts: state.accounts, cardId: "card-primary", windows: cc.windows, assignments: cc.assignments, recipientId: ACTOR, nowMs: Date.parse(testClock), states: rc.states, alreadyAttempted: rc.alreadyAttempted });
      check(results, "ledger-derived reminder becomes eligible", planned.length === 1, { eligible: planned.length });
      const identity = { cardId: "card-primary", statementId: closed.id, due: closed.dueDate, recipientId: ACTOR };
      const intentCmd = { operationId: "e2e-reminder-intent", expectedVersion: 0, value: { kind: "reminder-intent", identity, slot: testDate + "T15" } };
      const intent = commitConfig(cw, intentCmd), intentAgain = commitConfig(cw, intentCmd);
      check(results, "persistent reminder intention is deduplicated", JSON.stringify(intent) === JSON.stringify(intentAgain) && intent.journalSeq === null);
      commitEvent(w, { operationId: "e2e-card-full-payment", expectedRevision: 0, kind: "save", event: { id: "e2e-card-full-payment", kind: "card-payment", date: testDate, amount: 35e4, cardAccount: "card-primary", payingAccount: "bank-main" } });
      state = readState(host);
      cc = cardConfig(state.configuration.history, "card-primary");
      const after = cardReport(state.history, state.accounts, "card-primary", cc.windows, cc.assignments, testDate), afterCfg = reminderConfig(state.configuration.history, ACTOR);
      const afterPlan = planCardReminders({ history: state.history, accounts: state.accounts, cardId: "card-primary", windows: cc.windows, assignments: cc.assignments, recipientId: ACTOR, nowMs: Date.parse(testClock), states: afterCfg.states, alreadyAttempted: afterCfg.alreadyAttempted });
      check(results, "full payment clears due statement without false reminder", after.dueNow === 0 && after.owed === 1e5 && afterPlan.length === 0, { dueNow: after.dueNow, owed: after.owed, reminders: afterPlan.length });
      const bankRecon = commitConfig(cw, { operationId: "e2e-bank-reconciliation", expectedVersion: 0, value: { kind: "observation", equityAccount: "equity-opening", observation: { id: "e2e-bank-reconciliation", accountId: "bank-main", date: testDate, capturedAt: testClock, coveredThroughSeq: 11, observed: 13250400 } } });
      check(results, "bank observation commits linked balanced adjustment", bankRecon.journalSeq === 12, { journalSeq: bankRecon.journalSeq });
      const zero = commitConfig(cw, { operationId: "e2e-zero-cash", expectedVersion: 0, value: { kind: "observation", equityAccount: "equity-opening", observation: { id: "e2e-zero-cash", accountId: "cash-wallet", date: testDate, capturedAt: testClock, coveredThroughSeq: 12, observed: 2e5 } } });
      check(results, "zero difference observation persists without a fake transaction", zero.journalSeq === null);
      const final = readState(host), cfg = reportingConfig(final.configuration.history, testDate);
      requireValid(cfg.budget, "e2e-budget-missing");
      const report = reportFinance(final.history, final.accounts, testDate, cfg.budget, cfg.policies), fc = cardConfig(final.configuration.history, "card-primary");
      const card = cardReport(final.history, final.accounts, "card-primary", fc.windows, fc.assignments, testDate), wealth = report.wealth, balances = report.balances;
      check(results, "income expenditure and savings reconcile", report.totals.income === 5e6 && report.totals.expenditure === 650100 && report.totals.savings === 4349900, { income: report.totals.income, expenditure: report.totals.expenditure, savings: report.totals.savings });
      check(results, "budget allocations and remaining amount reconcile", report.budget.remaining === 195e4 && report.budget.unknownAllocations.length === 0, { remaining: report.budget.remaining, unknown: report.budget.unknownAllocations.length });
      check(results, "account balances reconcile", balances.get("bank-main") === 13250400 && balances.get("cash-wallet") === 2e5 && balances.get("investment-portfolio") === 1e6, { bank: balances.get("bank-main"), cash: balances.get("cash-wallet"), investment: balances.get("investment-portfolio") });
      check(results, "liquid wealth and both net worth definitions reconcile", wealth.complete && wealth.conventionalNetWorth === 14350400 && wealth.availableLiquid === 11400400 && wealth.ownerNetWorth === 12400400, { conventional: wealth.conventionalNetWorth, available: wealth.availableLiquid, owner: wealth.ownerNetWorth });
      check(results, "card liability and statement report reconcile", card.owed === 1e5 && card.dueNow === 0 && card.upcoming === 1e5, { owed: card.owed, dueNow: card.dueNow, upcoming: card.upcoming });
      const formula = final.latest.get("e2e-formula-safe");
      check(results, "formula-like note remains inert plain text", formula?.status === "active" && formula.event.note === '=HYPERLINK("https://example.invalid","not executed")');
      const unauthorized = w.commit("intruder", { operationId: "e2e-unauthorised", expectedRevision: 0, kind: "save", event: { id: "e2e-unauthorised", kind: "expense", date: testDate, amount: 100, categoryAccount: "expense-food", fundingAccount: "bank-main" } });
      check(results, "unauthorised actor cannot write", unauthorized.status === "rejected" && unauthorized.code === "forbidden");
      const snap = snapshot(host, 0, 0, 200);
      check(results, "journal and configuration cursors share one consistent cut", snap.basis.journalSeq === 12 && snap.basis.configSeq === 11 && snap.journal.nextCursor === 12 && snap.configuration.nextCursor === 11, snap.basis);
      const failed = results.filter((r) => !r.ok).length, result = { ok: failed === 0, tests: results.length, passed: results.length - failed, failed, journalRevisions: final.history.length, configurationRevisions: final.configuration.history.length, metrics: { incomePaise: report.totals.income, expenditurePaise: report.totals.expenditure, savingsPaise: report.totals.savings, budgetRemainingPaise: report.budget.remaining, bankBalancePaise: balances.get("bank-main"), cashBalancePaise: balances.get("cash-wallet"), investmentBalancePaise: balances.get("investment-portfolio"), cardOwedPaise: card.owed, conventionalNetWorthPaise: wealth.conventionalNetWorth, availableLiquidPaise: wealth.availableLiquid, ownerNetWorthPaise: wealth.ownerNetWorth }, results };
      Logger.log(JSON.stringify(result));
      return result;
    } catch (error) {
      const result = { ok: false, tests: results.length, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length + 1, error: error instanceof ValidationError ? error.code : "internal-error", results };
      Logger.log(JSON.stringify(result));
      return result;
    }
  }
  return __toCommonJS(main_exports);
})();

function doGet(e) { return BudgetV2.doGet(e); }
function doPost(e) { return BudgetV2.doPost(e); }
function setupBudgetV2Staging() { return BudgetV2.setupBudgetV2Staging(); }
function getStagingStatus() { return BudgetV2.getStagingStatus(); }
function runStagingAcceptance() { return BudgetV2.runStagingAcceptance(); }
