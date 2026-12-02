# API 2.0 Migration Playbook

This document records every change made to migrate from `@companion-module/base` v1.x (API 1.x) to v2.x (API 2.0) for Companion 4.3+. It serves as a replayable guide — if the `api2` branch needs to be rebuilt from a future `master`, follow these steps in order.

**Source:** https://companion.free/for-developers/module-development/api-changes/v2.0

## Dependencies

| Package                   | Before     | After     |
| ------------------------- | ---------- | --------- |
| `@companion-module/base`  | `~1.11.0`  | `~2.0.4`  |
| `@companion-module/tools` | `^2.6.1`   | `^3.2.1`  |
| `eslint`                  | `^9.27.0`  | `^10.2.0` |
| Node engine               | `>=22 <23` | `^22.20`  |

**Why base 2.0.x:** Companion 4.3 accepts only module API 2.0.x, while 5.0 accepts up to 2.1 and 5.1 up to 2.2. Staying on 2.0.x lets one v3 build run on Companion 4.3, 5.0 and 5.1. Moving to 2.1+ (for action results, gauges, preset alternatives or the `node26` runtime) would drop Companion 4.3. Tools 3.2 bundles an eslint 10 config, so eslint must be 10.x.

## Merging later master changes into api2

When merging new `master` (API 1.x) work into `api2`:

- Resolve `package.json`/`yarn.lock` by keeping the API 2.0 dependencies, then `yarn install`.
- New presets must use `type: 'simple'` (master uses `'button'`).
- New upgrade scripts must read options with `unwrap()`, write them with `val()`, and skip options where `isExpression` is true. Config values stay plain.
- Keep upgrade script positions identical on both lines. Never add a script to only one line.
- Replace any no-argument `checkFeedbacks()` with `checkAllFeedbacks()`.

---

## Step 1: Update manifest.json

**File:** `companion/manifest.json`

Add `"type": "connection"` to the root object. This is a new required field.

```json
{
  "type": "connection",
  ...
}
```

---

## Step 2: Replace `runEntrypoint` with default export

**File:** `src/main.js`

**Before:**

```javascript
import { InstanceBase, InstanceStatus, runEntrypoint } from '@companion-module/base'
import { UpgradeScripts } from './upgrades.js'
// ...
class SonyVISCAInstance extends InstanceBase { ... }
runEntrypoint(SonyVISCAInstance, UpgradeScripts)
```

**After:**

```javascript
import { InstanceBase, InstanceStatus } from '@companion-module/base'
// ...
export default class SonyVISCAInstance extends InstanceBase { ... }
export { UpgradeScripts } from './upgrades.js'
```

**Why:** `runEntrypoint` is removed in base 2.x. Modules must use a default export for the class and a named `UpgradeScripts` export.

---

## Step 3: Convert `setVariableDefinitions` from array to object

**File:** `src/variables.js`

**Before:**

```javascript
this.setVariableDefinitions([
  { variableId: 'panPosition', name: 'Pan Position' },
  ...
])
```

**After:**

```javascript
this.setVariableDefinitions({
  panPosition: { name: 'Pan Position' },
  ...
})
```

**Why:** API 2.0 changes the signature from an array of `{variableId, name}` objects to an object keyed by `variableId`.

**Implementation note:** The `variables` array in our module has extra metadata (`block`, `models`) used for filtering. The array is kept for filtering logic; only the call to `setVariableDefinitions` is transformed to produce the object format.

---

## Step 4: Replace `checkFeedbacks()` with `checkAllFeedbacks()`

**Files:** `src/actions.js`, `src/main.js`

All 35 calls to `this.checkFeedbacks()` (no arguments) must become `this.checkAllFeedbacks()`. The zero-argument form is removed in API 2.0. Calls with specific feedback names (`this.checkFeedbacks('feedbackId')`) are unchanged.

**Why:** API 2.0 removes the ambiguous no-argument `checkFeedbacks()` and adds explicit `checkAllFeedbacks()`.

---

## Step 5: Remove `parseVariablesInString` usage

**File:** `src/actions.js` (custom VISCA command action)

**Before:**

```javascript
event.options.cmd = await context.parseVariablesInString(event.options.cmd)
```

**After:** Remove this line. Instead, ensure the `cmd` textinput option has `useVariables: true` set in the action definition. Companion will automatically parse variables before the callback receives the value.

**Why:** `parseVariablesInString` is removed. Companion 4.3+ handles variable parsing automatically based on option definitions.

---

## Step 6: Update upgrade scripts for new option shape

**File:** `src/upgrades.js`

In API 2.0, action/feedback options arrive as `{ isExpression: false, value: <actualValue> }` instead of bare values. All existing upgrade scripts that read or write `action.options.xyz` or `feedback.options.xyz` must be updated to handle this wrapper.

**Before:**

```javascript
action.options = { val: '1' }
```

**After:**

```javascript
action.options = { val: { isExpression: false, value: '1' } }
```

Reads must also unwrap: `action.options.val` → `action.options.val.value` (with guards for old format).

**Implementation:** Added `val(v)` and `unwrap(opt)` helpers at the top of `upgrades.js`. All option reads use `unwrap()`, all writes use `val()`. The `wbCustom` existence check changed from `hasOwnProperty` to `=== undefined`. Config values remain plain objects (not wrapped).

---

## Step 7: Overhaul presets to sections/groups/definitions

**File:** `src/presets.js`

**Before:** Presets use a flat `category` property:

```javascript
{ type: 'button', category: 'Pan/Tilt', name: 'Up', ... }
```

**After:** Presets are registered via `setPresetDefinitions(structure, presets)` with two arguments:

1. `presets` — flat object of preset definitions (remove `category`, change `type: 'button'` to `type: 'simple'`)
2. `structure` — array of sections that reference preset IDs directly (no groups needed for simple cases)

```javascript
const structure = [
  { id: 'pan-tilt', name: 'Pan/Tilt', definitions: ['panTilt-up', 'panTilt-down', ...] }
]
```

**Implementation:** `getPresetDefinitions()` now returns `{ structure, presets }`. Structure is built dynamically by collecting filtered preset IDs per category. Categories map to section IDs: `'Pan/Tilt'` → `'pan-tilt'`, etc. `main.js` destructures and passes both args.

**Why:** API 2.0 introduces a hierarchical preset organization (sections → groups → definitions) replacing the flat category system. The `definitions` property accepts either group objects or direct preset ID strings.

---

## Step 8: Upgrade package.json dependencies

Update `package.json`:

- `@companion-module/base`: `~1.11.0` → `~2.0.3`
- `@companion-module/tools`: `^2.6.1` → `^3.0.0`
- `eslint`: `^9.27.0` → `^9.39.3` (peer dep of tools 3.x)
- `prettier`: `^3.5.3` → `^3.8.1` (peer dep of tools 3.x)
- `packageManager`: `yarn@4.9.1` → `yarn@4.13.0` (needed for parent `.yarnrc.yml` compat)
- Node engine: `>=22 <23` → `^22.20`

Run `yarn install` to update lockfile.

**Note:** Yarn version bump was required because the parent Companion repo's `.yarnrc.yml` uses `npmMinimalAgeGate` which Yarn 4.9.x doesn't recognize.

---

## Additional Changes (non-breaking, but recommended)

### Feedback lifecycle

- `subscribe` callback removed (we don't use it — no changes needed)
- `callback` now receives `previousOptions` parameter for change detection

### isVisible → isVisibleExpression

- We don't use function-based `isVisible` — no changes needed

### relativeDelay removed from presets

- We don't use `relativeDelay` — no changes needed. All delays are now relative by default.

### New logging utility

- Optional: can adopt `createModuleLogger` for scoped logging

### sortName property

- Optional: can add `sortName` to actions/feedbacks for UI ordering
