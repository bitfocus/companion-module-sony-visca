// import { CHOICES } from './choices.js'
// import { Regex } from '@companion-module/base'
import { degreesToRaw, getFocusRange, getZoomMax, rawToDegrees } from './variables.js'
import {
	CAP_ADVANCED,
	CAP_ADVANCED_LEGACY,
	CAP_ALL_CAMERAS,
	CAP_AUTO_FRAMING,
	CAP_BRIGHTNESS,
	CAP_FR7,
	CAP_FR7_AM7,
	CAP_ICR,
	CAP_PICTURE_EFFECT,
	CAP_RAMP_CURVE,
	CAP_TELECONVERT,
	CAP_X1000,
	CAP_X1000_FR7,
	CAP_X400_CORE_X40UH,
	CAP_X400_ONLY,
	CAP_X400_X1000,
	CAP_X400_X1000_NO_H780,
	CAP_X400_X40UH,
	CAP_X400_X40UH_SE,
	CAP_TALLY,
	filterByModel,
} from './model-caps.js'

// Picture settings that only have a Direct command (8x 01 7E 01 cc 0p 0p FF).
// `offset` converts between the raw value sent to the camera and the state/variable value
// (the inquiry parser stores knee slope and gamma levels centred on 0).
const STEPPED_PICTURE_SETTINGS = {
	kneePoint: { cmd: 0x6e, min: 0, max: 12, reset: 6, offset: 0 },
	kneeSlope: { cmd: 0x6f, min: 0, max: 14, reset: 7, offset: 7 },
	gammaLevel: { cmd: 0x71, min: 0, max: 14, reset: 7, offset: 7 },
	blackGammaLevel: { cmd: 0x72, min: 0, max: 14, reset: 7, offset: 7 },
}

function sendSteppedPictureSetting(self, camId, key, raw) {
	const def = STEPPED_PICTURE_SETTINGS[key]
	const val = Math.max(def.min, Math.min(def.max, Math.round(raw)))
	const cmd = Buffer.from(camId + '\x01\x7E\x01\x00\x00\x00\xFF', 'binary')
	cmd.writeUInt8(def.cmd, 4)
	cmd.writeUInt8((val >> 4) & 0x0f, 5)
	cmd.writeUInt8(val & 0x0f, 6)
	self.VISCA.send(cmd)
	// Optimistic update; polling replaces it with the camera's value on the next cycle
	self.state[key] = val - def.offset
	self.updateVariables()
}

// Direct set from a user-facing level (e.g. -7..+7 for knee slope and gamma levels)
function setSteppedPictureLevel(self, camId, key, level) {
	const def = STEPPED_PICTURE_SETTINGS[key]
	sendSteppedPictureSetting(self, camId, key, (parseInt(level) || 0) + def.offset)
}

// Up/Down/Reset for a Direct-only setting, stepping from the last known value
function adjustSteppedPictureSetting(self, camId, key, direction) {
	const def = STEPPED_PICTURE_SETTINGS[key]
	const known = self.state[key]
	const current = typeof known === 'number' ? known + def.offset : def.reset
	let target = def.reset
	if (direction === '2') target = current + 1
	else if (direction === '3') target = current - 1
	sendSteppedPictureSetting(self, camId, key, target)
}

// Shared options for the dial "nudge" actions
const NUDGE_OPTIONS = [
	{ type: 'number', label: 'Speed (0-7)', id: 'speed', min: 0, max: 7, default: 4 },
	{
		type: 'number',
		label: 'Move time per step (ms)',
		id: 'duration',
		min: 30,
		max: 2000,
		default: 150,
		tooltip: 'How long each nudge moves before stopping. Further nudges within this time extend the move.',
	},
]

function clampSpeed7(value) {
	const s = parseInt(value)
	return Number.isFinite(s) ? Math.max(0, Math.min(7, s)) : 4
}

// Start a move and schedule its stop. A new nudge before the stop fires restarts the timer,
// so continuous dial rotation becomes one continuous move.
function nudge(self, key, startCmd, stopCmd, durationMs) {
	self.nudgeTimers ??= {}
	clearTimeout(self.nudgeTimers[key])
	self.VISCA.send(startCmd)
	const ms = Math.max(30, Math.min(2000, parseInt(durationMs) || 150))
	self.nudgeTimers[key] = setTimeout(() => {
		delete self.nudgeTimers[key]
		self.VISCA.send(stopCmd)
	}, ms)
}

// --- Dial support -----------------------------------------------------------------------
// Dial presets report press/release so turning while the dial is held can switch to fine
// steps, and the tap action only runs when the dial was released without being turned.

function dialState(self, key) {
	self.dials ??= {}
	return (self.dials[key] ??= { held: false, rotated: false })
}

// Called by every dial turn. Returns true when the dial is held (fine mode).
function noteDialTurn(self, key) {
	const d = dialState(self, key)
	if (d.held) d.rotated = true
	return d.held
}

/**
 * Next position for a stepped move. Quick successive steps continue from the last target
 * rather than the polled position, which can lag behind the camera and undo steps.
 * Returns null when the position is unknown.
 */
function nextDialTarget(self, key, current, delta, min, max) {
	const d = dialState(self, key)
	const now = Date.now()
	const base = d.target !== undefined && now - d.targetTime < 1500 ? d.target : current
	if (!Number.isFinite(base)) return null
	d.target = Math.max(min, Math.min(max, Math.round(base + delta)))
	d.targetTime = now
	return d.target
}

// Pan/Tilt/Zoom/Focus Direct: `o` uses the ptzfDirect option shape
function sendPtzfDirect(self, camId, o) {
	if (o.usePan || o.useTilt) {
		// VISCA absolute moves always carry both axes: an unticked axis keeps the camera's reported position
		const toRaw = (value, axis) =>
			o.units === 'deg' ? degreesToRaw(self.config.model, value, axis, self.state.imageFlip) : value
		const pan = o.usePan ? toRaw(parseFloat(o.pan), 'pan') : self.state.panPosition
		const tilt = o.useTilt ? toRaw(parseFloat(o.tilt), 'tilt') : self.state.tiltPosition
		if (Number.isFinite(pan) && Number.isFinite(tilt)) {
			const spd = Math.min(Math.max(parseInt(o.speed) || 12, 1), 24)
			self.VISCA.send(buildPtPositionCmd(self, 0x02, spd, Math.round(pan), Math.round(tilt)))
		} else {
			self.log(
				'warn',
				'Pan/Tilt/Zoom/Focus Direct: current pan/tilt position unknown (is Camera Feedback off?). Tick both Pan and Tilt to move.',
			)
		}
	}
	if (o.useZoom) self.VISCA.send(buildLensDirectCmd(camId, 0x47, parseInt(o.zoom)))
	if (o.useFocus) {
		if (o.focusMode === 'auto') {
			self.VISCA.send(camId + '\x01\x04\x38\x02\xFF')
			self.state.focusMode = 'Auto'
		} else {
			// Focus Direct is ignored while auto focus is on, so switch to manual first
			self.VISCA.send(camId + '\x01\x04\x38\x03\xFF')
			self.VISCA.send(buildLensDirectCmd(camId, 0x48, parseInt(o.focus)))
			self.state.focusMode = 'Manual'
		}
		self.updateVariables()
		self.checkAllFeedbacks()
	}
}

// What tapping (press and release without turning) each dial does
function runDialTap(self, camId, dial) {
	const centerOnly = (flags) => ({ units: 'deg', speed: 12, pan: 0, tilt: 0, ...flags })
	switch (dial) {
		case 'pan':
			sendPtzfDirect(self, camId, centerOnly({ usePan: true }))
			break
		case 'tilt':
			sendPtzfDirect(self, camId, centerOnly({ useTilt: true }))
			break
		case 'zoom':
			self.VISCA.send(buildLensDirectCmd(camId, 0x47, 0))
			self.state.zoomPosition = 0
			self.updateVariables()
			break
		case 'focus': {
			const toManual = self.state.focusMode !== 'Manual'
			self.VISCA.send(camId + '\x01\x04\x38' + (toManual ? '\x03' : '\x02') + '\xFF')
			self.state.focusMode = toManual ? 'Manual' : 'Auto'
			self.updateVariables()
			self.checkAllFeedbacks()
			break
		}
	}
}

const FINE_STEP_OPTION = {
	type: 'number',
	label: 'Fine step while dial is held (position units)',
	id: 'fineStep',
	min: 1,
	max: 1000,
	default: 1,
}

const ADJUST_UP_DOWN_RESET = {
	type: 'dropdown',
	label: 'Adjust',
	id: 'val',
	choices: [
		{ id: '2', label: 'Up' },
		{ id: '3', label: 'Down' },
		{ id: '0', label: 'Reset' },
	],
	default: '0',
}

export function getActionDefinitions(self) {
	const camId = String.fromCharCode(parseInt(self.state.viscaId))
	let speed = getSpeedCodes(self)
	const all = {
		...getPanTiltActionDefinitions(self, camId, speed),
		...getLensActionDefinitions(self, camId, speed),
		...getExposureActionDefinitions(self, camId),
		...getColorActionDefinitions(self, camId),
		...getPresetActionDefinitions(self, camId),
		...getMiscActionDefinitions(self, camId),
	}
	return filterByModel(all, self.config.model)
}
function getPanTiltActionDefinitions(self, camId, speed) {
	const CHOICES = self.choices
	return {
		left: {
			name: 'Pan Left',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x01\x03\xFF')
			},
		},
		right: {
			name: 'Pan Right',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x02\x03\xFF')
			},
		},
		up: {
			name: 'Tilt Up',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x03\x01\xFF')
			},
		},
		down: {
			name: 'Tilt Down',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x03\x02\xFF')
			},
		},
		upLeft: {
			name: 'Up Left',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x01\x01\xFF')
			},
		},
		upRight: {
			name: 'Up Right',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x02\x01\xFF')
			},
		},
		downLeft: {
			name: 'Down Left',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x01\x02\xFF')
			},
		},
		downRight: {
			name: 'Down Right',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x02\x02\xFF')
			},
		},
		stop: {
			name: 'Pan/Tilt Stop',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x01' + speed.pan + speed.tilt + '\x03\x03\xFF')
			},
		},
		home: {
			name: 'Pan/Tilt Home',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x04\xFF')
			},
		},
		ptSlow: {
			name: 'Pan/Tilt Slow Mode',
			options: [
				{
					type: 'dropdown',
					label: 'Slow Mode On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.ptSlowMode === 'Slow' ? '0' : '1'
				if (val == '0') {
					self.VISCA.send(camId + '\x01\x06\x44\x03\xFF')
					self.state.ptSlowMode = 'Normal'
				} else {
					self.VISCA.send(camId + '\x01\x06\x44\x02\xFF')
					self.state.ptSlowMode = 'Slow'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
				self.VISCA.sendLowPriorityInquiry('090644')
			},
		},
		panSpeedAdjust: {
			name: 'Pan Speed (up/down/default)',
			options: [
				{
					type: 'dropdown',
					label: 'Pan Speed Adjust',
					id: 'val',
					default: '3',
					choices: [
						{ id: '1', label: 'Pan Speed +' },
						{ id: '2', label: 'Pan Speed -' },
						{ id: '3', label: 'Default' },
					],
				},
			],
			callback: async (action) => {
				switch (action.options.val) {
					case '1':
						if (self.speed.pan < 0x18) self.speed.pan++
						break
					case '2':
						if (self.speed.pan > 1) self.speed.pan--
						break
					case '3':
						self.speed.pan = 0x0c
						break
				}
				speed = getSpeedCodes(self)
			},
		},
		tiltSpeedAdjust: {
			name: 'Tilt Speed (up/down/default)',
			options: [
				{
					type: 'dropdown',
					label: 'Tilt Speed Adjust',
					id: 'val',
					default: '3',
					choices: [
						{ id: '1', label: 'Tilt Speed +' },
						{ id: '2', label: 'Tilt Speed -' },
						{ id: '3', label: 'Default' },
					],
				},
			],
			callback: async (action) => {
				switch (action.options.val) {
					case '1':
						if (self.speed.tilt < 0x17) self.speed.tilt++
						break
					case '2':
						if (self.speed.tilt > 1) self.speed.tilt--
						break
					case '3':
						self.speed.tilt = 0x0c
						break
				}
				speed = getSpeedCodes(self)
			},
		},
		panTiltSpeedAdjust: {
			name: 'Pan/Tilt Speed (up/down/default)',
			options: [
				{
					type: 'dropdown',
					label: 'Pan/Tilt Speed Adjust',
					id: 'val',
					default: '3',
					choices: [
						{ id: '1', label: 'Pan/Tilt Speed +' },
						{ id: '2', label: 'Pan/Tilt Speed -' },
						{ id: '3', label: 'Default' },
					],
				},
			],
			callback: async (action) => {
				switch (action.options.val) {
					case '1':
						if (self.speed.pan < 0x18) self.speed.pan++
						if (self.speed.tilt < 0x17) self.speed.tilt++
						break
					case '2':
						if (self.speed.pan > 1) self.speed.pan--
						if (self.speed.tilt > 1) self.speed.tilt--
						break
					case '3':
						self.speed.pan = 0x0c
						self.speed.tilt = 0x0c
						break
				}
				speed = getSpeedCodes(self)
			},
		},
		speedSet: {
			name: 'Set Pan and/or Tilt Speed',
			options: [
				{
					type: 'checkbox',
					label: 'Set Pan Value',
					id: 'pSet',
					default: true,
				},
				{
					type: 'checkbox',
					label: 'Set Tilt Value',
					id: 'tSet',
					default: true,
				},
				{
					type: 'dropdown',
					label: 'Speed',
					id: 'speed',
					default: '0C',
					choices: CHOICES.SPEED,
				},
			],
			callback: async (action) => {
				const s = parseInt(action.options.speed, 16)
				if (action.options.pSet) {
					self.speed.pan = s
				}
				if (action.options.tSet) {
					self.speed.tilt = parseInt(s, 16)
				}
				speed = getSpeedCodes(self)
			},
		},
		ptSpeedS: {
			// Legacy action for old presets
			name: 'Set Pan and Tilt Speed',
			options: [
				{
					type: 'dropdown',
					label: 'speed setting',
					id: 'speed',
					choices: CHOICES.SPEED,
					default: getIdOfDefault(CHOICES.SPEED),
				},
			],
			callback: async (event) => {
				self.speed.pan = parseInt(event.options.speed, 16)
				self.speed.tilt = parseInt(event.options.speed, 16)
				speed = getSpeedCodes(self)
			},
		},
		ptReset: {
			name: 'Pan/Tilt Reset',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x06\x05\xFF')
			},
		},
		ptAbsolute: {
			name: 'Pan/Tilt Absolute Position',
			options: [
				{
					type: 'dropdown',
					label: 'Units',
					id: 'units',
					choices: [
						{ id: 'raw', label: 'Raw' },
						{ id: 'deg', label: 'Degrees' },
					],
					default: 'raw',
				},
				{
					type: 'number',
					label: 'Pan Speed (1-24)',
					id: 'speed',
					min: 1,
					max: 24,
					default: 12,
				},
				{
					type: 'number',
					label: 'Pan Position',
					id: 'pan',
					tooltip: 'Raw: model dependent (e.g. -8704 to 8704 for X400). Degrees: e.g. -170 to 170',
					min: -87040,
					max: 87040,
					default: 0,
					step: 0.1,
				},
				{
					type: 'number',
					label: 'Tilt Position',
					id: 'tilt',
					tooltip: 'Raw: model dependent (e.g. -1024 to 4608 for X400). Degrees: e.g. -20 to 90',
					min: -49539,
					max: 45999,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const spd = Math.min(Math.max(parseInt(event.options.speed), 1), 24)
				let pan = parseFloat(event.options.pan)
				let tilt = parseFloat(event.options.tilt)
				if (event.options.units === 'deg') {
					pan = degreesToRaw(self.config.model, pan, 'pan', self.state.imageFlip)
					tilt = degreesToRaw(self.config.model, tilt, 'tilt', self.state.imageFlip)
				}
				self.VISCA.send(buildPtPositionCmd(self, 0x02, spd, pan, tilt))
			},
		},
		ptzfDirect: {
			name: 'Pan/Tilt/Zoom/Focus Direct',
			description: 'Move to a position. Tick the properties to set; unticked ones are left as they are.',
			options: [
				{ type: 'checkbox', id: 'usePan', label: 'Set Pan', default: true, disableAutoExpression: true },
				{ type: 'checkbox', id: 'useTilt', label: 'Set Tilt', default: true, disableAutoExpression: true },
				{ type: 'checkbox', id: 'useZoom', label: 'Set Zoom', default: true, disableAutoExpression: true },
				{ type: 'checkbox', id: 'useFocus', label: 'Set Focus', default: false, disableAutoExpression: true },
				{
					type: 'dropdown',
					label: 'Pan/Tilt Units',
					id: 'units',
					choices: [
						{ id: 'raw', label: 'Raw' },
						{ id: 'deg', label: 'Degrees' },
					],
					default: 'deg',
					disableAutoExpression: true,
					isVisibleExpression: '$(options:usePan) || $(options:useTilt)',
				},
				{
					type: 'number',
					label: 'Pan/Tilt Speed (1-24)',
					id: 'speed',
					min: 1,
					max: 24,
					default: 12,
					isVisibleExpression: '$(options:usePan) || $(options:useTilt)',
				},
				{
					type: 'number',
					label: 'Pan Position',
					id: 'pan',
					tooltip: 'Degrees: e.g. -170 to 170. Raw: model dependent (e.g. -8704 to 8704 for X400)',
					min: -87040,
					max: 87040,
					default: 0,
					step: 0.1,
					isVisibleExpression: '$(options:usePan)',
				},
				{
					type: 'number',
					label: 'Tilt Position',
					id: 'tilt',
					tooltip: 'Degrees: e.g. -20 to 90. Raw: model dependent (e.g. -1024 to 4608 for X400)',
					min: -49539,
					max: 45999,
					default: 0,
					step: 0.1,
					isVisibleExpression: '$(options:useTilt)',
				},
				{
					type: 'number',
					label: 'Zoom Position (0-65535)',
					id: 'zoom',
					min: 0,
					max: 65535,
					default: 0,
					isVisibleExpression: '$(options:useZoom)',
				},
				{
					type: 'dropdown',
					label: 'Focus Mode',
					id: 'focusMode',
					choices: [
						{ id: 'manual', label: 'Manual focus at position' },
						{ id: 'auto', label: 'Auto focus' },
					],
					default: 'manual',
					disableAutoExpression: true,
					isVisibleExpression: '$(options:useFocus)',
				},
				{
					type: 'number',
					label: 'Focus Position (0-65535)',
					id: 'focus',
					min: 0,
					max: 65535,
					default: 32768,
					isVisibleExpression: "$(options:useFocus) && $(options:focusMode) == 'manual'",
				},
			],
			callback: async (event) => {
				sendPtzfDirect(self, camId, event.options)
			},
		},
		ptRelative: {
			name: 'Pan/Tilt Relative Move (degrees)',
			options: [
				{
					type: 'number',
					label: 'Pan Speed (1-24)',
					id: 'speed',
					min: 1,
					max: 24,
					default: 12,
				},
				{
					type: 'number',
					label: 'Pan Offset (degrees)',
					id: 'pan',
					tooltip: 'Positive = right, negative = left',
					min: -340,
					max: 340,
					default: 0,
					step: 0.1,
				},
				{
					type: 'number',
					label: 'Tilt Offset (degrees)',
					id: 'tilt',
					tooltip: 'Positive = up, negative = down',
					min: -300,
					max: 300,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const spd = Math.min(Math.max(parseInt(event.options.speed), 1), 24)
				const curPanDeg = rawToDegrees(self.config.model, self.state.panPosition, 'pan', self.state.imageFlip) ?? 0
				const curTiltDeg = rawToDegrees(self.config.model, self.state.tiltPosition, 'tilt', self.state.imageFlip) ?? 0
				const pan = degreesToRaw(
					self.config.model,
					curPanDeg + parseFloat(event.options.pan),
					'pan',
					self.state.imageFlip,
				)
				const tilt = degreesToRaw(
					self.config.model,
					curTiltDeg + parseFloat(event.options.tilt),
					'tilt',
					self.state.imageFlip,
				)
				self.VISCA.send(buildPtPositionCmd(self, 0x02, spd, pan, tilt))
			},
		},
		ptStep: {
			name: 'Pan/Tilt Step (for dials)',
			description:
				'Move a small amount in one direction using the camera’s relative move (works without camera feedback)',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: 'left', label: 'Pan Left' },
						{ id: 'right', label: 'Pan Right' },
						{ id: 'up', label: 'Tilt Up' },
						{ id: 'down', label: 'Tilt Down' },
					],
					default: 'right',
				},
				{
					type: 'number',
					label: 'Step (degrees)',
					id: 'step',
					min: 0.1,
					max: 45,
					step: 0.1,
					default: 1,
				},
				FINE_STEP_OPTION,
				{
					type: 'number',
					label: 'Speed (1-24)',
					id: 'speed',
					min: 1,
					max: 24,
					default: 12,
				},
			],
			callback: async (event) => {
				const o = event.options
				const spd = Math.min(Math.max(parseInt(o.speed) || 12, 1), 24)
				const sign = o.dir === 'left' || o.dir === 'down' ? -1 : 1
				const axis = o.dir === 'left' || o.dir === 'right' ? 'pan' : 'tilt'
				let amount
				if (noteDialTurn(self, axis)) {
					// Dial held: move by raw position units for precise framing
					amount = sign * Math.max(1, parseInt(o.fineStep) || 1)
				} else {
					const step = Math.abs(parseFloat(o.step) || 1)
					amount = degreesToRaw(self.config.model, sign * step, axis, self.state.imageFlip)
				}
				const pan = axis === 'pan' ? amount : 0
				const tilt = axis === 'tilt' ? amount : 0
				// 8x 01 06 03 vv ww <pan amount> <tilt amount> FF — relative to the current position
				self.VISCA.send(buildPtPositionCmd(self, 0x03, spd, pan, tilt))
			},
		},
		dialButton: {
			name: 'Dial Press/Release (for dials)',
			description:
				'Put "Press" in a dial’s press actions and "Release" in its release actions. Turning while pressed uses fine steps; releasing without turning runs the tap action.',
			options: [
				{
					type: 'dropdown',
					label: 'Dial',
					id: 'dial',
					choices: [
						{ id: 'pan', label: 'Pan (tap: center pan)' },
						{ id: 'tilt', label: 'Tilt (tap: level tilt)' },
						{ id: 'zoom', label: 'Zoom (tap: zoom full wide)' },
						{ id: 'focus', label: 'Focus (tap: toggle auto/manual focus)' },
					],
					default: 'pan',
				},
				{
					type: 'dropdown',
					label: 'Event',
					id: 'phase',
					choices: [
						{ id: 'down', label: 'Press' },
						{ id: 'up', label: 'Release' },
					],
					default: 'down',
				},
				{
					type: 'checkbox',
					label: 'Run the tap action on release',
					id: 'tap',
					default: true,
				},
			],
			callback: async (event) => {
				const o = event.options
				const d = dialState(self, o.dial)
				if (o.phase === 'down') {
					d.held = true
					d.rotated = false
					return
				}
				const tapped = d.held && !d.rotated
				d.held = false
				d.rotated = false
				if (tapped && o.tap) runDialTap(self, camId, o.dial)
			},
		},
		ptSpeedType: {
			models: CAP_X1000_FR7,
			name: 'Pan/Tilt Speed Type',
			options: [
				{
					type: 'dropdown',
					label: 'Speed Type',
					id: 'val',
					choices: [
						{ id: '08', label: 'Normal' },
						{ id: '04', label: 'Extended Range' },
						{ id: '18', label: 'Extended Step' },
					],
					default: '08',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x06\x45' + String.fromCharCode(parseInt(event.options.val, 16) & 0xff) + '\xFF')
			},
		},
		rampCurve: {
			models: CAP_RAMP_CURVE,
			name: 'Ramp Curve',
			options: [
				{
					type: 'dropdown',
					label: 'Ramp Curve',
					id: 'val',
					choices: CHOICES.RAMP_CURVE,
					default: '2',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x06\x31' + String.fromCharCode(val) + '\xFF')
				self.state.rampCurve = val
				self.updateVariables()
				self.VISCA.sendLowPriorityInquiry('090631')
			},
		},
		panReverse: {
			models: CAP_X1000,
			name: 'Pan Reverse (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Pan Reverse',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x06\x00' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
		tiltReverse: {
			models: CAP_X1000,
			name: 'Tilt Reverse (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Tilt Reverse',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x09\x00' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
	}
}

function getLensActionDefinitions(self, camId) {
	// const CHOICES = self.choices
	return {
		zoomI: {
			name: 'Zoom In - standard speed',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x07\x02\xFF')
			},
		},
		zoomO: {
			name: 'Zoom Out - standard speed',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x07\x03\xFF')
			},
		},
		zoomInVS: {
			name: 'Zoom In - variable speed',
			options: [
				{
					type: 'dropdown',
					label: 'Zoom Speed for this button',
					id: 'val',
					default: 'v',
					choices: [
						{ id: 'v', label: 'Zoom Speed - Variable' },
						{ id: '7', label: 'Zoom Speed 7 (fast)' },
						{ id: '6', label: 'Zoom Speed 6' },
						{ id: '5', label: 'Zoom Speed 5' },
						{ id: '4', label: 'Zoom Speed 4' },
						{ id: '3', label: 'Zoom Speed 3' },
						{ id: '2', label: 'Zoom Speed 2' },
						{ id: '1', label: 'Zoom Speed 1' },
						{ id: '0', label: 'Zoom Speed 0 (slow)' },
					],
				},
			],
			callback: async (event) => {
				const s = parseInt(event.options.val) || self.speed.zoom
				const b = String.fromCharCode(0x20 + s)
				self.VISCA.send(camId + '\x01\x04\x07' + b + '\xFF')
			},
		},
		zoomOutVS: {
			name: 'Zoom Out - variable speed',
			options: [
				{
					type: 'dropdown',
					label: 'Zoom Speed for this button',
					id: 'val',
					default: 'v',
					choices: [
						{ id: 'v', label: 'Zoom Speed - Variable' },
						{ id: '7', label: 'Zoom Speed 7 (fast)' },
						{ id: '6', label: 'Zoom Speed 6' },
						{ id: '5', label: 'Zoom Speed 5' },
						{ id: '4', label: 'Zoom Speed 4' },
						{ id: '3', label: 'Zoom Speed 3' },
						{ id: '2', label: 'Zoom Speed 2' },
						{ id: '1', label: 'Zoom Speed 1' },
						{ id: '0', label: 'Zoom Speed 0 (slow)' },
					],
				},
			],
			callback: async (event) => {
				const s = parseInt(event.options.val) || self.speed.zoom
				const b = String.fromCharCode(0x30 + s)
				self.VISCA.send(camId + '\x01\x04\x07' + b + '\xFF')
			},
		},
		zoomS: {
			name: 'Zoom Stop',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x07\x00\xFF')
			},
		},
		zoomNudge: {
			name: 'Zoom Nudge (for dials)',
			description:
				'Zoom briefly, then stop. Repeated nudges keep zooming, so turning a dial zooms smoothly. While the dial is held, steps by the fine amount instead (needs the zoom position from Camera Feedback).',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: 'in', label: 'In (tele)' },
						{ id: 'out', label: 'Out (wide)' },
					],
					default: 'in',
				},
				...NUDGE_OPTIONS,
				FINE_STEP_OPTION,
			],
			callback: async (event) => {
				const o = event.options
				const sign = o.dir === 'out' ? -1 : 1
				if (noteDialTurn(self, 'zoom')) {
					const fine = sign * Math.max(1, parseInt(o.fineStep) || 1)
					const max = getZoomMax(self.config.model, self.state.zoomMode)
					const target = nextDialTarget(self, 'zoom', self.state.zoomPosition, fine, 0, max)
					if (target !== null) {
						self.VISCA.send(buildLensDirectCmd(camId, 0x47, target))
						self.state.zoomPosition = target
						self.updateVariables()
						return
					}
					// Position unknown: fall back to the shortest, slowest nudge
					o.speed = 0
					o.duration = 30
				}
				const base = o.dir === 'out' ? 0x30 : 0x20
				nudge(
					self,
					'zoom',
					camId + '\x01\x04\x07' + String.fromCharCode(base + clampSpeed7(o.speed)) + '\xFF',
					camId + '\x01\x04\x07\x00\xFF',
					o.duration,
				)
			},
		},
		zoomInHighRes: {
			models: CAP_FR7_AM7,
			name: 'Zoom In - High Resolution Speed (FR7/AM7)',
			options: [
				{
					type: 'number',
					label: 'Speed (0-32766)',
					id: 'speed',
					min: 0,
					max: 32766,
					default: 16383,
				},
			],
			callback: async (event) => {
				const spd = Math.min(Math.max(parseInt(event.options.speed), 0), 0x7ffe)
				const buf = Buffer.from(camId + '\x01\x7E\x04\x17\x02\x00\x00\x00\x00\xFF', 'binary')
				buf[6] = (spd >> 12) & 0x0f
				buf[7] = (spd >> 8) & 0x0f
				buf[8] = (spd >> 4) & 0x0f
				buf[9] = spd & 0x0f
				self.VISCA.send(buf)
			},
		},
		zoomOutHighRes: {
			models: CAP_FR7_AM7,
			name: 'Zoom Out - High Resolution Speed (FR7/AM7)',
			options: [
				{
					type: 'number',
					label: 'Speed (0-32766)',
					id: 'speed',
					min: 0,
					max: 32766,
					default: 16383,
				},
			],
			callback: async (event) => {
				const spd = Math.min(Math.max(parseInt(event.options.speed), 0), 0x7ffe)
				const buf = Buffer.from(camId + '\x01\x7E\x04\x17\x03\x00\x00\x00\x00\xFF', 'binary')
				buf[6] = (spd >> 12) & 0x0f
				buf[7] = (spd >> 8) & 0x0f
				buf[8] = (spd >> 4) & 0x0f
				buf[9] = spd & 0x0f
				self.VISCA.send(buf)
			},
		},
		zoomStopHighRes: {
			models: CAP_FR7_AM7,
			name: 'Zoom Stop - High Resolution (FR7/AM7)',
			options: [],
			callback: async () => {
				self.VISCA.send(Buffer.from(camId + '\x01\x7E\x04\x17\x00\x00\x00\x00\x00\xFF', 'binary'))
			},
		},
		// TODO: Add variable rework feedback
		zoomMode: {
			name: 'Zoom Mode (digital/optical/clear image)',
			options: [
				{
					type: 'dropdown',
					label: 'Zoom Mode',
					id: 'mode',
					choices: [
						{ id: '2', label: 'Digital' },
						{ id: '3', label: 'Optical only' },
						{ id: '4', label: 'Clear Image Zoom' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x06' + String.fromCharCode(parseInt(event.options.mode, 16) & 0xff) + '\xFF')
				switch (event.options.mode) {
					case '2':
						self.state.zoomMode = 'Digital'
						break
					case '3':
						self.state.zoomMode = 'Optical'
						break
					case '4':
						self.state.zoomMode = 'clr img'
						break
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		zoomModeToggle: {
			name: 'Zoom Mode Toggle (up to three modes)',
			options: [
				{
					type: 'dropdown',
					label: 'Mode A',
					id: 'modeA',
					choices: [
						{ id: '4', label: 'Clear Image Zoom' },
						{ id: '3', label: 'Optical only' },
						{ id: '2', label: 'Digital' },
					],
					default: '4',
				},
				{
					type: 'dropdown',
					label: 'Mode B (optional)',
					id: 'modeB',
					choices: [
						{ id: 'none', label: 'None' },
						{ id: '4', label: 'Clear Image Zoom' },
						{ id: '3', label: 'Optical only' },
						{ id: '2', label: 'Digital' },
					],
					default: '3',
				},
				{
					type: 'dropdown',
					label: 'Mode C (optional)',
					id: 'modeC',
					choices: [
						{ id: 'none', label: 'None' },
						{ id: '4', label: 'Clear Image Zoom' },
						{ id: '3', label: 'Optical only' },
						{ id: '2', label: 'Digital' },
					],
					default: 'none',
				},
			],
			callback: async (event) => {
				const viscaCmds = { 2: '\x02', 3: '\x03', 4: '\x04' }
				const stateNames = { 2: 'Digital', 3: 'Optical', 4: 'Clr Img' }
				const modes = [event.options.modeA]
				if (event.options.modeB !== 'none') modes.push(event.options.modeB)
				if (event.options.modeC !== 'none') modes.push(event.options.modeC)
				const currentIdx = modes.findIndex((m) => stateNames[m] === self.state.zoomMode)
				const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % modes.length : 0
				const target = modes[nextIdx]
				self.VISCA.send(camId + '\x01\x04\x06' + viscaCmds[target] + '\xFF')
				self.state.zoomMode = stateNames[target]
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		zoomSpeedAdjust: {
			name: 'Zoom Speed (up/down/default)',
			options: [
				{
					type: 'dropdown',
					label: 'Zoom Speed Adjust',
					id: 'val',
					default: '1',
					choices: [
						{ id: 'u', label: 'Zoom Speed +' },
						{ id: 'd', label: 'Zoom Speed -' },
						{ id: '7', label: 'Zoom Speed 7 (fast)' },
						{ id: '6', label: 'Zoom Speed 6' },
						{ id: '5', label: 'Zoom Speed 5' },
						{ id: '4', label: 'Zoom Speed 4' },
						{ id: '3', label: 'Zoom Speed 3' },
						{ id: '2', label: 'Zoom Speed 2' },
						{ id: '1', label: 'Zoom Speed 1 (standard)' },
						{ id: '0', label: 'Zoom Speed 0 (slow)' },
					],
				},
			],
			callback: async (action) => {
				switch (action.options.val) {
					case 'u':
						if (self.speed.zoom < 7) self.speed.zoom++
						break
					case 'd':
						if (self.speed.zoom > 0) self.speed.zoom--
						break
					default: {
						const s = parseInt(action.options.val)
						if (s >= 0 && s <= 7) {
							self.speed.zoom = s
						}
					}
				}
				self.updateVariables()
			},
		},
		focusSpeedAdjust: {
			name: 'Focus Speed (up/down/default)',
			options: [
				{
					type: 'dropdown',
					label: 'Focus Speed Adjust',
					id: 'val',
					default: '1',
					choices: [
						{ id: 'u', label: 'Focus Speed +' },
						{ id: 'd', label: 'Focus Speed -' },
						{ id: '7', label: 'Focus Speed 7 (fast)' },
						{ id: '6', label: 'Focus Speed 6' },
						{ id: '5', label: 'Focus Speed 5' },
						{ id: '4', label: 'Focus Speed 4' },
						{ id: '3', label: 'Focus Speed 3' },
						{ id: '2', label: 'Focus Speed 2' },
						{ id: '1', label: 'Focus Speed 1 (standard)' },
						{ id: '0', label: 'Focus Speed 0 (slow)' },
					],
				},
			],
			callback: async (action) => {
				switch (action.options.val) {
					case 'u':
						if (self.speed.focus < 7) self.speed.focus++
						break
					case 'd':
						if (self.speed.focus > 0) self.speed.focus--
						break
					default: {
						const s = parseInt(action.options.val)
						if (s >= 0 && s <= 7) {
							self.speed.focus = s
						}
					}
				}
				self.updateVariables()
			},
		},
		focusM: {
			name: 'Focus Mode (auto/manual)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto / Manual Focus',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Auto Focus' },
						{ id: '1', label: 'Manual Focus' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.focusMode === 'Manual' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x38\x03\xFF')
					self.state.focusMode = 'Manual'
				} else {
					self.VISCA.send(camId + '\x01\x04\x38\x02\xFF')
					self.state.focusMode = 'Auto'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		focusN: {
			name: 'Focus Near - standard speed',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x08\x03\xFF')
			},
		},
		focusF: {
			name: 'Focus Far - standard speed',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x08\x02\xFF')
			},
		},
		focusNearVS: {
			name: 'Focus Near - variable speed',
			options: [
				{
					type: 'dropdown',
					label: 'Focus Speed for this button',
					id: 'val',
					default: 'v',
					choices: [
						{ id: 'v', label: 'Focus Speed - Variable' },
						{ id: '7', label: 'Focus Speed 7 (fast)' },
						{ id: '6', label: 'Focus Speed 6' },
						{ id: '5', label: 'Focus Speed 5' },
						{ id: '4', label: 'Focus Speed 4' },
						{ id: '3', label: 'Focus Speed 3' },
						{ id: '2', label: 'Focus Speed 2' },
						{ id: '1', label: 'Focus Speed 1' },
						{ id: '0', label: 'Focus Speed 0 (slow)' },
					],
				},
			],
			callback: async (event) => {
				const s = parseInt(event.options.val) || self.speed.focus
				const b = String.fromCharCode(0x30 + s)
				self.VISCA.send(camId + '\x01\x04\x08' + b + '\xFF')
			},
		},
		focusFarVS: {
			name: 'Focus Far - variable speed',
			options: [
				{
					type: 'dropdown',
					label: 'Focus Speed for this button',
					id: 'val',
					default: 'v',
					choices: [
						{ id: 'v', label: 'Focus Speed - Variable' },
						{ id: '7', label: 'Focus Speed 7 (fast)' },
						{ id: '6', label: 'Focus Speed 6' },
						{ id: '5', label: 'Focus Speed 5' },
						{ id: '4', label: 'Focus Speed 4' },
						{ id: '3', label: 'Focus Speed 3' },
						{ id: '2', label: 'Focus Speed 2' },
						{ id: '1', label: 'Focus Speed 1' },
						{ id: '0', label: 'Focus Speed 0 (slow)' },
					],
				},
			],
			callback: async (event) => {
				const s = parseInt(event.options.val) || self.speed.focus
				const b = String.fromCharCode(0x20 + s)
				self.VISCA.send(camId + '\x01\x04\x08' + b + '\xFF')
			},
		},
		focusS: {
			name: 'Focus Stop',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x08\x00\xFF')
			},
		},
		focusStep: {
			name: 'Focus Step (for dials)',
			description:
				'Step focus by a fixed amount from the current position (Focus Direct). Uses the fine amount while the dial is held. If the focus position is unknown (Camera Feedback off), makes a very short slow focus move instead.',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: 'far', label: 'Far' },
						{ id: 'near', label: 'Near' },
					],
					default: 'far',
				},
				{
					type: 'number',
					label: 'Step (position units)',
					id: 'step',
					min: 1,
					max: 4096,
					default: 128,
				},
				FINE_STEP_OPTION,
				{
					type: 'checkbox',
					label: 'Switch to manual focus first',
					id: 'manual',
					default: true,
					tooltip: 'The camera ignores focus moves while auto focus is on',
				},
			],
			callback: async (event) => {
				const o = event.options
				if (o.manual && self.state.focusMode !== 'Manual') {
					self.VISCA.send(camId + '\x01\x04\x38\x03\xFF')
					self.state.focusMode = 'Manual'
					self.updateVariables()
					self.checkAllFeedbacks()
				}
				// Higher focus position = nearer
				const sign = o.dir === 'near' ? 1 : -1
				const held = noteDialTurn(self, 'focus')
				const amount = held ? Math.max(1, parseInt(o.fineStep) || 1) : Math.max(1, parseInt(o.step) || 128)
				const [far, near] = getFocusRange(self.config.model)
				const target = nextDialTarget(self, 'focus', self.state.focusPosition, sign * amount, far, near)
				if (target !== null) {
					self.VISCA.send(buildLensDirectCmd(camId, 0x48, target))
					self.state.focusPosition = target
					self.updateVariables()
					return
				}
				const base = o.dir === 'near' ? 0x30 : 0x20
				nudge(
					self,
					'focus',
					camId + '\x01\x04\x08' + String.fromCharCode(base) + '\xFF',
					camId + '\x01\x04\x08\x00\xFF',
					held ? 30 : 60,
				)
			},
		},
		focusOpaf: {
			name: 'One Push Auto Focus',
			// FR7/AM7 don't implement 04 18; they use Push AF/MF (7E 04 58) instead (#88)
			excludeModels: CAP_FR7_AM7,
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x18\x01\xFF')
			},
		},
		focusInfinity: {
			name: 'Focus Infinity',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x18\x02\xFF')
			},
		},
		focusDirect: {
			name: 'Focus Direct Position',
			options: [
				{
					type: 'number',
					label: 'Focus Position (0-65535)',
					id: 'val',
					min: 0,
					max: 65535,
					default: 32768,
				},
			],
			callback: async (event) => {
				const pos = parseInt(event.options.val) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x04\x48\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((pos >> 12) & 0x0f, 4)
				cmd.writeUInt8((pos >> 8) & 0x0f, 5)
				cmd.writeUInt8((pos >> 4) & 0x0f, 6)
				cmd.writeUInt8(pos & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		zoomDirect: {
			name: 'Zoom Direct Position',
			options: [
				{
					type: 'number',
					label: 'Zoom Position (0-65535)',
					id: 'val',
					min: 0,
					max: 65535,
					default: 0,
				},
			],
			callback: async (event) => {
				const pos = parseInt(event.options.val) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x04\x47\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((pos >> 12) & 0x0f, 4)
				cmd.writeUInt8((pos >> 8) & 0x0f, 5)
				cmd.writeUInt8((pos >> 4) & 0x0f, 6)
				cmd.writeUInt8(pos & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		teleConvert: {
			models: CAP_TELECONVERT,
			name: 'Tele Convert (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Tele Convert On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.teleConvert === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x7E\x04\x36\x02\xFF')
				} else {
					self.VISCA.send(camId + '\x01\x7E\x04\x36\x03\xFF')
				}
			},
		},
		afMode: {
			models: CAP_ADVANCED,
			name: 'AF Mode (Normal/Interval/Zoom Trigger)',
			options: [
				{
					type: 'dropdown',
					label: 'AF Mode',
					id: 'val',
					choices: [
						{ id: '0', label: 'Normal' },
						{ id: '1', label: 'Interval' },
						{ id: '2', label: 'Zoom Trigger' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x57' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
				const modes = { 0: 'Normal', 1: 'Interval', 2: 'Zoom Trigger' }
				self.state.afMode = modes[parseInt(event.options.val)] ?? self.state.afMode
				self.updateVariables()
			},
		},
		afSensitivity: {
			models: CAP_ADVANCED,
			name: 'AF Sensitivity (Normal/Low)',
			options: [
				{
					type: 'dropdown',
					label: 'AF Sensitivity',
					id: 'val',
					choices: [
						{ id: '2', label: 'Normal' },
						{ id: '3', label: 'Low' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x58' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
				self.state.afSensitivity = event.options.val === '3' ? 'Low' : 'Normal'
				self.updateVariables()
			},
		},
		afIntervalTime: {
			models: CAP_ADVANCED,
			name: 'AF Interval Time',
			options: [
				{
					type: 'number',
					label: 'Operating Time (0-255)',
					id: 'opTime',
					min: 0,
					max: 255,
					default: 5,
				},
				{
					type: 'number',
					label: 'Staying Time (0-255)',
					id: 'stayTime',
					min: 0,
					max: 255,
					default: 5,
				},
			],
			callback: async (event) => {
				const op = parseInt(event.options.opTime) & 0xff
				const stay = parseInt(event.options.stayTime) & 0xff
				let cmd = Buffer.from(camId + '\x01\x04\x27\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((op >> 4) & 0x0f, 4)
				cmd.writeUInt8(op & 0x0f, 5)
				cmd.writeUInt8((stay >> 4) & 0x0f, 6)
				cmd.writeUInt8(stay & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		focusNearLimitDirect: {
			models: CAP_ADVANCED,
			name: 'Focus Near Limit Direct',
			options: [
				{
					type: 'number',
					label: 'Focus Near Limit Position (0-65535)',
					id: 'val',
					min: 0,
					max: 65535,
					default: 4096,
				},
			],
			callback: async (event) => {
				const pos = parseInt(event.options.val) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x04\x28\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((pos >> 12) & 0x0f, 4)
				cmd.writeUInt8((pos >> 8) & 0x0f, 5)
				cmd.writeUInt8((pos >> 4) & 0x0f, 6)
				cmd.writeUInt8(pos & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		zoomSpeedType: {
			models: CAP_X1000,
			name: 'Zoom Speed Type',
			options: [
				{
					type: 'dropdown',
					label: 'Speed Type',
					id: 'val',
					choices: [
						{ id: '08', label: 'Normal' },
						{ id: '04', label: 'Extended Range' },
					],
					default: '08',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x04\x57' + String.fromCharCode(parseInt(event.options.val, 16) & 0xff) + '\xFF',
				)
			},
		},
		lensInit: {
			models: CAP_FR7,
			name: 'Lens Init',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x19\x01\xFF')
			},
		},
	}
}

function getExposureActionDefinitions(self, camId) {
	const CHOICES = self.choices
	return {
		// TODO Add variable and rework feedbacks
		expM: {
			name: 'Exposure Mode (auto/manual/shutter/iris/gain/bright)',
			options: [
				{
					type: 'dropdown',
					label: 'Mode setting',
					id: 'val',
					choices: [
						{ id: '0', label: 'Full auto' },
						{ id: '1', label: 'Manual' },
						{ id: '2', label: 'Shutter Pri' },
						{ id: '3', label: 'Iris Pri' },
						{ id: '4', label: 'Gain Pri' },
						{ id: '5', label: 'Bright' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				const viscaCmds = { 0: '\x00', 1: '\x03', 2: '\x0A', 3: '\x0B', 4: '\x0E', 5: '\x0D' }
				const stateNames = { 0: 'Auto', 1: 'Manual', 2: 'Shutter Pri', 3: 'Iris Pri', 4: 'Gain Pri', 5: 'Bright' }
				const val = parseInt(event.options.val)
				if (viscaCmds[val]) {
					self.VISCA.send(camId + '\x01\x04\x39' + viscaCmds[val] + '\xFF')
					self.state.exposureMode = stateNames[val]
					self.updateVariables()
					self.checkAllFeedbacks()
				}
			},
		},
		expMToggle: {
			name: 'Exposure Mode Toggle (between two modes)',
			options: [
				{
					type: 'dropdown',
					label: 'Mode A',
					id: 'modeA',
					choices: [
						{ id: '0', label: 'Full Auto' },
						{ id: '1', label: 'Manual' },
						{ id: '2', label: 'Shutter Pri' },
						{ id: '3', label: 'Iris Pri' },
						{ id: '4', label: 'Gain Pri' },
						{ id: '5', label: 'Bright' },
					],
					default: '0',
				},
				{
					type: 'dropdown',
					label: 'Mode B',
					id: 'modeB',
					choices: [
						{ id: '0', label: 'Full Auto' },
						{ id: '1', label: 'Manual' },
						{ id: '2', label: 'Shutter Pri' },
						{ id: '3', label: 'Iris Pri' },
						{ id: '4', label: 'Gain Pri' },
						{ id: '5', label: 'Bright' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				const viscaCmds = { 0: '\x00', 1: '\x03', 2: '\x0A', 3: '\x0B', 4: '\x0E', 5: '\x0D' }
				const stateNames = { 0: 'Auto', 1: 'Manual', 2: 'Shutter Pri', 3: 'Iris Pri', 4: 'Gain Pri', 5: 'Bright' }
				const a = parseInt(event.options.modeA)
				const b = parseInt(event.options.modeB)
				const target = self.state.exposureMode === stateNames[a] ? b : a
				self.VISCA.send(camId + '\x01\x04\x39' + viscaCmds[target] + '\xFF')
				self.state.exposureMode = stateNames[target]
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		irisAdjust: {
			name: 'Iris Adjust (up/down)',
			options: [
				{
					type: 'dropdown',
					label: 'Iris setting',
					id: 'val',
					choices: [
						{ id: '1', label: 'Iris Up' },
						{ id: '2', label: 'Iris Down' },
					],
					default: '1',
				},
				...(isFr7Model(self)
					? [
							{
								type: 'dropdown',
								label: 'Step',
								id: 'step',
								choices: [
									{ id: '10', label: 'Fine' },
									{ id: '20', label: 'Medium' },
									{ id: '40', label: 'Coarse' },
								],
								default: '20',
								allowCustom: true,
								regex: '/^(?!00)[0-9a-fA-F]{2}$/',
							},
						]
					: []),
			],
			callback: async (event) => {
				if (isFr7Model(self)) {
					const direction = parseInt(event.options.val)
					if (direction !== 1 && direction !== 2) {
						return
					}
					const step = getHexStep(event.options.step)
					let cmd = Buffer.from(camId + '\x01\x7E\x04\x4B\x00\x00\x00\xFF', 'binary')
					cmd.writeUInt8(direction === 1 ? 0x02 : 0x03, 5)
					cmd.writeUInt8((step & 0xf0) >> 4, 6)
					cmd.writeUInt8(step & 0x0f, 7)
					self.VISCA.send(cmd)
					return
				}
				switch (parseInt(event.options.val)) {
					case 1:
						self.VISCA.send(camId + '\x01\x04\x0B\x02\xFF')
						break
					case 2:
						self.VISCA.send(camId + '\x01\x04\x0B\x03\xFF')
						break
				}
			},
		},
		irisS: {
			name: 'Set Iris',
			options: [
				{
					type: 'dropdown',
					label: 'Iris adjust',
					id: 'val',
					choices: CHOICES.IRIS,
					default: getIdOfDefault(CHOICES.IRIS),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x04\x4B\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 6)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		gainAdjust: {
			name: 'Gain Adjust (up/down)',
			options: [
				{
					type: 'dropdown',
					label: 'Gain adjust',
					id: 'val',
					default: '1',
					choices: [
						{ id: '1', label: 'Gain Up' },
						{ id: '2', label: 'Gain Down' },
					],
				},
				...(isFr7Model(self)
					? [
							{
								type: 'dropdown',
								label: 'Step',
								id: 'step',
								choices: [
									{ id: '01', label: 'Single' },
									{ id: '10', label: 'Fine' },
									{ id: '20', label: 'Medium' },
									{ id: '40', label: 'Coarse' },
								],
								default: '01',
								allowCustom: true,
								regex: '/^(?!00)[0-9a-fA-F]{2}$/',
							},
						]
					: []),
			],
			callback: async (event) => {
				if (isFr7Model(self)) {
					const direction = parseInt(event.options.val)
					if (direction !== 1 && direction !== 2) {
						return
					}
					const step = getHexStep(event.options.step)
					await sendFr7GainAdjust(self, camId, direction, step)
					return
				}
				switch (parseInt(event.options.val)) {
					case 1:
						self.VISCA.send(camId + '\x01\x04\x0C\x02\xFF')
						break
					case 2:
						self.VISCA.send(camId + '\x01\x04\x0C\x03\xFF')
						break
				}
			},
		},
		gainS: {
			name: 'Set Gain',
			options: [
				{
					type: 'dropdown',
					label: 'Gain setting',
					id: 'val',
					choices: CHOICES.GAIN,
					default: getIdOfDefault(CHOICES.GAIN),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x04\x4C\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 6)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		shutterAdjust: {
			name: 'Shutter Adjust (up/down)',
			options: [
				{
					type: 'dropdown',
					label: 'Shutter adjust',
					id: 'val',
					choices: [
						{ id: '1', label: 'Shutter Up' },
						{ id: '2', label: 'Shutter Down' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				switch (parseInt(event.options.val)) {
					case 1:
						self.VISCA.send(camId + '\x01\x04\x0A\x02\xFF')
						break
					case 2:
						self.VISCA.send(camId + '\x01\x04\x0A\x03\xFF')
						break
				}
			},
		},
		shutS: {
			name: 'Set Shutter',
			options: [
				{
					type: 'dropdown',
					label: 'Shutter setting',
					id: 'val',
					choices: CHOICES.SHUTTER,
					default: getIdOfDefault(CHOICES.SHUTTER),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x04\x4A\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 6)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		brightnessAdjust: {
			models: CAP_BRIGHTNESS,
			name: 'Brightness Adjust (up/down)',
			options: [
				{
					type: 'dropdown',
					label: 'Brightness adjust',
					id: 'val',
					choices: [
						{ id: '1', label: 'Brightness Up' },
						{ id: '2', label: 'Brightness Down' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				switch (event.options.val) {
					case '1':
						self.VISCA.send(camId + '\x01\x04\x0D\x02\xFF')
						break
					case '2':
						self.VISCA.send(camId + '\x01\x04\x0D\x03\xFF')
						break
				}
			},
		},
		brightnessSet: {
			models: CAP_BRIGHTNESS,
			name: 'Set Brightness',
			options: [
				{
					type: 'dropdown',
					label: 'Brightness setting',
					id: 'val',
					choices: CHOICES.BRIGHTNESS,
					default: '11',
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x04\x4D\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 6)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		exposureCompOnOff: {
			name: 'Exposure Compensation (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Exposure Compensation On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.expCompOnOff === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x3E\x02\xFF')
					self.state.expCompOnOff = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x3E\x03\xFF')
					self.state.expCompOnOff = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		exposureComp: {
			name: 'Exposure Compensation (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Exp Comp Adjust',
					id: 'val',
					default: '3',
					choices: [
						{ id: '1', label: 'Exposure Compensation +' },
						{ id: '2', label: 'Exposure Compensation -' },
						{ id: '3', label: 'Reset' },
					],
				},
			],
			callback: async (event) => {
				if (event.options.val == 1) {
					self.VISCA.send(camId + '\x01\x04\x0E\x02\xFF')
					return
				}
				if (event.options.val == 2) {
					self.VISCA.send(camId + '\x01\x04\x0E\x03\xFF')
					return
				}
				if (event.options.val == 3) {
					self.VISCA.send(camId + '\x01\x04\x0E\x00\xFF')
					return
				}
			},
		},
		exposureCompDirect: {
			name: 'Exposure Compensation Set Value',
			options: [
				{
					type: 'dropdown',
					label: 'Offset',
					id: 'offset',
					choices: CHOICES.EXPOSURE_COMPENSATION,
					default: '07',
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x04\x4E\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.offset, 16) & 0xf0) >> 4, 6)
				cmd.writeUInt8(parseInt(event.options.offset, 16) & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		aperture: {
			models: CAP_ADVANCED_LEGACY,
			name: 'Aperture Compensation (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Mode setting',
					id: 'val',
					choices: [
						{ id: '1', label: 'Aperture +' },
						{ id: '2', label: 'Aperture -' },
						{ id: '3', label: 'Reset' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				if (event.options.val == 1) {
					self.VISCA.send(camId + '\x01\x04\x02\x02\xFF')
					return
				}
				if (event.options.val == 2) {
					self.VISCA.send(camId + '\x01\x04\x02\x03\xFF')
					return
				}
				if (event.options.val == 3) {
					self.VISCA.send(camId + '\x01\x04\x02\x00\xFF')
					return
				}
			},
		},
		WDR: {
			models: CAP_ADVANCED_LEGACY,
			name: 'Wide Dynamic Range (off/low/mid/high)',
			options: [
				{
					type: 'dropdown',
					label: 'WDR Settings',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'Low' },
						{ id: '2', label: 'Mid' },
						{ id: '3', label: 'High' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				if (event.options.val == 0) {
					self.VISCA.send(camId + '\x01\x7E\x04\x00\x00\xFF')
					return
				}
				if (event.options.val == 1) {
					self.VISCA.send(camId + '\x01\x7E\x04\x00\x01\xFF')
					return
				}
				if (event.options.val == 2) {
					self.VISCA.send(camId + '\x01\x7E\x04\x00\x02\xFF')
					return
				}
				if (event.options.val == 3) {
					self.VISCA.send(camId + '\x01\x7E\x04\x00\x03\xFF')
					return
				}
			},
		},
		noiseReduction: {
			name: 'Noise Reduction Level (off-strong)',
			options: [
				{
					type: 'dropdown',
					label: 'Noise Reduction Level',
					id: 'level',
					choices: [
						{ id: '0', label: '0-Off' },
						{ id: '1', label: '1-Weak' },
						{ id: '2', label: '2' },
						{ id: '3', label: '3-Default' },
						{ id: '4', label: '4' },
						{ id: '5', label: '5-Strong' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x53' + String.fromCharCode(parseInt(event.options.level, 16) & 0xff) + '\xFF')
			},
		},
		backlightComp: {
			name: 'Backlight Compensation (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Backlight Compensation On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.backlightComp === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x33\x02\xFF')
					self.state.backlightComp = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x33\x03\xFF')
					self.state.backlightComp = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		spotlightComp: {
			name: 'Spotlight Compensation (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Spotlight Compensation On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.spotlightComp === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x3A\x02\xFF')
					self.state.spotlightComp = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x3A\x03\xFF')
					self.state.spotlightComp = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		autoSlowShutter: {
			name: 'Auto Slow Shutter (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto Slow Shutter On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.slowShutter === 'Auto' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x5A\x02\xFF')
					self.state.slowShutter = 'Auto'
				} else {
					self.VISCA.send(camId + '\x01\x04\x5A\x03\xFF')
					self.state.slowShutter = 'Manual'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		highSensitivity: {
			models: CAP_ADVANCED_LEGACY,
			name: 'High Sensitivity (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'High Sensitivity On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.highSensitivity === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x5E\x02\xFF')
					self.state.highSensitivity = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x5E\x03\xFF')
					self.state.highSensitivity = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		lowLightBasisBrightness: {
			models: CAP_ADVANCED,
			name: 'Low Light Basis Brightness (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.lowLightBasisBrightness === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x05\x39\x02\xFF')
					self.state.lowLightBasisBrightness = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x05\x39\x03\xFF')
					self.state.lowLightBasisBrightness = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
				self.VISCA.sendLowPriorityInquiry('090539')
			},
		},
		basisBrightnessLevel: {
			models: CAP_ADVANCED,
			name: 'Basis Brightness Level',
			options: [
				{
					type: 'dropdown',
					label: 'Level',
					id: 'val',
					choices: [
						{ id: '4', label: 'Level 4 (dark)' },
						{ id: '5', label: 'Level 5' },
						{ id: '6', label: 'Level 6' },
						{ id: '7', label: 'Level 7 (default)' },
						{ id: '8', label: 'Level 8' },
						{ id: '9', label: 'Level 9' },
						{ id: '10', label: 'Level 10 (bright)' },
					],
					default: '7',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x05\x49' + String.fromCharCode(val) + '\xFF')
				self.state.basisBrightnessLevel = val
				self.updateVariables()
				self.VISCA.sendLowPriorityInquiry('090549')
			},
		},
		gainLimitSet: {
			models: CAP_ADVANCED_LEGACY,
			name: 'Set Gain Limit',
			options: [
				{
					type: 'dropdown',
					label: 'Gain Limit',
					id: 'val',
					choices: CHOICES.GAIN_LIMIT ?? [{ id: '09', label: '24 db' }],
					default: CHOICES.GAIN_LIMIT ? getIdOfDefault(CHOICES.GAIN_LIMIT) : '09',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x2C' + String.fromCharCode(parseInt(event.options.val, 16) & 0x0f) + '\xFF')
			},
		},
		maxShutterSet: {
			models: CAP_ADVANCED,
			name: 'Set Max Shutter',
			options: [
				{
					type: 'dropdown',
					label: 'Max Shutter',
					id: 'val',
					choices: CHOICES.MAX_SHUTTER ?? CHOICES.SHUTTER,
					default: CHOICES.MAX_SHUTTER ? getIdOfDefault(CHOICES.MAX_SHUTTER) : getIdOfDefault(CHOICES.SHUTTER),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x05\x2A\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 5)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 6)
				self.VISCA.send(cmd)
			},
		},
		minShutterSet: {
			models: CAP_ADVANCED,
			name: 'Set Min Shutter',
			options: [
				{
					type: 'dropdown',
					label: 'Min Shutter',
					id: 'val',
					choices: CHOICES.SHUTTER,
					default: getIdOfDefault(CHOICES.SHUTTER),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x05\x2A\x01\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 5)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 6)
				self.VISCA.send(cmd)
			},
		},
		visibilityEnhancer: {
			models: CAP_ADVANCED,
			name: 'Visibility Enhancer (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Visibility Enhancer On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.ve === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x3D\x06\xFF')
					self.state.ve = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x3D\x03\xFF')
					self.state.ve = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		veSettings: {
			models: CAP_ADVANCED,
			name: 'Visibility Enhancer Settings',
			options: [
				{
					type: 'number',
					label: 'Effect Level (0-6)',
					id: 'level',
					min: 0,
					max: 6,
					default: 3,
				},
				{
					type: 'dropdown',
					label: 'Brightness Compensation',
					id: 'brightness',
					choices: [
						{ id: '0', label: 'Very Dark' },
						{ id: '1', label: 'Dark' },
						{ id: '2', label: 'Standard' },
						{ id: '3', label: 'Bright' },
					],
					default: '2',
				},
				{
					type: 'dropdown',
					label: 'Compensation Level',
					id: 'compLevel',
					choices: [
						{ id: '0', label: 'Low' },
						{ id: '1', label: 'Mid' },
						{ id: '2', label: 'High' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				const level = parseInt(event.options.level) & 0x0f
				const brightness = parseInt(event.options.brightness) & 0x0f
				const comp = parseInt(event.options.compLevel) & 0x0f
				self.VISCA.send(
					camId +
						'\x01\x04\x2D\x00' +
						String.fromCharCode(level) +
						String.fromCharCode(brightness) +
						String.fromCharCode(comp) +
						'\x00\x00\x00\x00\xFF',
				)
			},
		},
		aeSpeedDirect: {
			models: CAP_ADVANCED,
			name: 'AE Speed Direct',
			options: [
				{
					type: 'number',
					label: 'AE Speed (1-48)',
					id: 'val',
					min: 1,
					max: 48,
					default: 1,
				},
			],
			callback: async (event) => {
				const speed = Math.min(Math.max(parseInt(event.options.val), 1), 48)
				self.VISCA.send(camId + '\x01\x04\x5D' + String.fromCharCode(speed & 0xff) + '\xFF')
			},
		},
		gainPointOnOff: {
			models: CAP_ADVANCED,
			name: 'Gain Point (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Gain Point On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				if (event.options.bol == '1') {
					self.VISCA.send(camId + '\x01\x05\x0C\x02\xFF')
				} else {
					self.VISCA.send(camId + '\x01\x05\x0C\x03\xFF')
				}
			},
		},
		gainPointPosition: {
			models: CAP_ADVANCED,
			name: 'Gain Point Position',
			options: [
				{
					type: 'dropdown',
					label: 'Gain Point Position',
					id: 'val',
					choices: CHOICES.GAIN,
					default: getIdOfDefault(CHOICES.GAIN),
				},
			],
			callback: async (event) => {
				let cmd = Buffer.from(camId + '\x01\x05\x4C\x00\x00\xFF', 'binary')
				cmd.writeUInt8((parseInt(event.options.val, 16) & 0xf0) >> 4, 4)
				cmd.writeUInt8(parseInt(event.options.val, 16) & 0x0f, 5)
				self.VISCA.send(cmd)
			},
		},
		defog: {
			models: CAP_X400_ONLY,
			name: 'Defog (on/off with level)',
			options: [
				{
					type: 'dropdown',
					label: 'Defog On/Off',
					id: 'bol',
					choices: [
						{ id: '3', label: 'Off' },
						{ id: '2', label: 'On' },
					],
					default: '3',
				},
				{
					type: 'dropdown',
					label: 'Level',
					id: 'level',
					choices: [
						{ id: '1', label: 'Weak' },
						{ id: '2', label: 'Medium' },
						{ id: '3', label: 'Strong' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				const onOff = parseInt(event.options.bol) & 0x0f
				const level = event.options.bol === '3' ? 0 : parseInt(event.options.level) & 0x0f
				self.VISCA.send(camId + '\x01\x04\x37' + String.fromCharCode(onOff) + String.fromCharCode(level) + '\xFF')
			},
		},
		irCorrection: {
			models: CAP_ADVANCED_LEGACY,
			name: 'IR Correction (Standard/IR Light)',
			options: [
				{
					type: 'dropdown',
					label: 'IR Correction',
					id: 'val',
					choices: [
						{ id: '0', label: 'Standard' },
						{ id: '1', label: 'IR Light' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x11' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		noiseReduction2d3d: {
			models: CAP_ADVANCED,
			name: '2D/3D Noise Reduction (separate)',
			options: [
				{
					type: 'dropdown',
					label: '2D NR Level',
					id: 'nr2d',
					choices: [
						{ id: '0', label: '0 - Off' },
						{ id: '1', label: '1' },
						{ id: '2', label: '2' },
						{ id: '3', label: '3' },
						{ id: '4', label: '4' },
						{ id: '5', label: '5' },
					],
					default: '3',
				},
				{
					type: 'dropdown',
					label: '3D NR Level',
					id: 'nr3d',
					choices: [
						{ id: '0', label: '0 - Off' },
						{ id: '1', label: '1' },
						{ id: '2', label: '2' },
						{ id: '3', label: '3' },
						{ id: '4', label: '4' },
						{ id: '5', label: '5' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				const nr2d = parseInt(event.options.nr2d) & 0x0f
				const nr3d = parseInt(event.options.nr3d) & 0x0f
				self.VISCA.send(camId + '\x01\x05\x53' + String.fromCharCode(nr2d) + String.fromCharCode(nr3d) + '\xFF')
			},
		},
		// FR7 ND controls
		ndFilterMode: {
			models: CAP_FR7_AM7,
			name: 'ND Filter Mode (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Mode',
					id: 'val',
					choices: [
						{ id: '0', label: 'Preset' },
						{ id: '1', label: 'Variable' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x52' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		ndVariableAdjust: {
			models: CAP_FR7_AM7,
			name: 'ND Variable Adjust (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x12' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		ndVariableDirect: {
			models: CAP_FR7_AM7,
			name: 'ND Variable Direct (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'ND Value',
					id: 'val',
					choices: [
						{ id: '00', label: '1/4' },
						{ id: '01', label: '1/5' },
						{ id: '02', label: '1/6' },
						{ id: '03', label: '1/7' },
						{ id: '04', label: '1/8' },
						{ id: '05', label: '1/10' },
						{ id: '06', label: '1/11' },
						{ id: '07', label: '1/13' },
						{ id: '08', label: '1/16' },
						{ id: '09', label: '1/19' },
						{ id: '0A', label: '1/23' },
						{ id: '0B', label: '1/27' },
						{ id: '0C', label: '1/32' },
						{ id: '0D', label: '1/38' },
						{ id: '0E', label: '1/45' },
						{ id: '0F', label: '1/54' },
						{ id: '10', label: '1/64' },
						{ id: '11', label: '1/76' },
						{ id: '12', label: '1/91' },
						{ id: '13', label: '1/108' },
						{ id: '14', label: '1/128' },
					],
					default: '08',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x42\x00\x00' +
						String.fromCharCode((val >> 4) & 0x0f) +
						String.fromCharCode(val & 0x0f) +
						'\xFF',
				)
			},
		},
		autoNdFilter: {
			models: CAP_FR7_AM7,
			name: 'Auto ND Filter (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto ND',
					id: 'val',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x53' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		ndClear: {
			models: CAP_FR7_AM7,
			name: 'ND Clear/Filtered (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'ND Clear',
					id: 'val',
					choices: [
						{ id: '3', label: 'Clear' },
						{ id: '2', label: 'Filtered' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x54' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		autoIris: {
			models: CAP_FR7_AM7,
			name: 'Auto Iris (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto Iris',
					id: 'val',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x05\x34' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		autoShutter: {
			models: CAP_FR7_AM7,
			name: 'Auto Shutter (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto Shutter',
					id: 'val',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x05\x35' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		agc: {
			models: CAP_FR7_AM7,
			name: 'AGC (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'AGC',
					id: 'val',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x01\x75' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
	}
}

function getColorActionDefinitions(self, camId) {
	// const CHOICES = self.choices
	return {
		whiteBal: {
			name: isFr7Model(self)
				? 'White Balance Mode (ATW/Memory A/Preset)'
				: 'White Balance Mode (auto/indoor/outdoor/one push/ATW/manual)',
			options: [
				{
					type: 'dropdown',
					label: 'WB setting',
					id: 'val',
					choices: isFr7Model(self)
						? [
								{ id: '4', label: 'ATW' },
								{ id: '5', label: 'Memory A' },
								{ id: 'A', label: 'Preset' },
							]
						: [
								{ id: '0', label: 'Auto1 - Auto' },
								{ id: '1', label: 'Indoor' },
								{ id: '2', label: 'Outdoor' },
								{ id: '3', label: 'One push WB' },
								{ id: '4', label: 'Auto2 - ATW' },
								{ id: '5', label: 'Manual' },
							],
					default: isFr7Model(self) ? '4' : '0',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16)
				self.VISCA.send(camId + '\x01\x04\x35' + String.fromCharCode(val & 0x0f) + '\xFF')
			},
		},
		wbModeStandard: {
			name: 'White Balance Mode (auto/indoor/outdoor/one push/ATW/manual)',
			hideFromHelp: true,
			models: CAP_ADVANCED_LEGACY,
			options: [
				{
					type: 'dropdown',
					label: 'WB setting',
					id: 'val',
					choices: [
						{ id: '0', label: 'Auto1 - Auto' },
						{ id: '1', label: 'Indoor' },
						{ id: '2', label: 'Outdoor' },
						{ id: '3', label: 'One push WB' },
						{ id: '4', label: 'Auto2 - ATW' },
						{ id: '5', label: 'Manual' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16)
				self.VISCA.send(camId + '\x01\x04\x35' + String.fromCharCode(val & 0x0f) + '\xFF')
			},
		},
		wbModeFr7: {
			name: 'White Balance Mode (ATW/Memory A/Preset)',
			hideFromHelp: true,
			models: CAP_FR7_AM7,
			options: [
				{
					type: 'dropdown',
					label: 'WB setting',
					id: 'val',
					choices: [
						{ id: '4', label: 'ATW' },
						{ id: '5', label: 'Memory A' },
						{ id: 'A', label: 'Preset' },
					],
					default: '4',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16)
				self.VISCA.send(camId + '\x01\x04\x35' + String.fromCharCode(val & 0x0f) + '\xFF')
			},
		},
		wbTrigger: {
			name: 'One push WB trigger',
			options: [],
			callback: async () => {
				self.VISCA.send(camId + '\x01\x04\x10\x05\xFF')
			},
		},
		wbAdjust: {
			name: 'White Balance Adjust (red/blue - up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Red/Blue',
					id: 'rb',
					choices: [
						{ id: 'r', label: 'Red' },
						{ id: 'b', label: 'Blue' },
					],
					default: 'r',
				},
				{
					type: 'dropdown',
					label: 'Up/Down/Reset',
					id: 'val',
					choices: [
						{ id: '1', label: 'Up' },
						{ id: '2', label: 'Down' },
						{ id: '3', label: 'Reset' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				const cmd = event.options.rb == 'r' ? '\x01\x04\x03' : '\x01\x04\x04'
				const ops = { 1: '\x02', 2: '\x03', 3: '\x00' }
				self.VISCA.send(camId + cmd + (ops[event.options.val] ?? '\x00') + '\xFF')
			},
		},
		wbCustom: {
			name: 'White Balance - Set custom values',
			options: [
				{
					type: 'checkbox',
					label: 'Set Red Gain',
					id: 'rSet',
					default: true,
				},
				{
					type: 'number',
					label: 'Red',
					id: 'rVal',
					tooltip: 'Sets the red gain, 192 is the default',
					min: 0,
					max: 255,
					default: 192,
					step: 1,
				},
				{
					type: 'checkbox',
					label: 'Set Blue Gain',
					id: 'bSet',
					default: true,
				},
				{
					type: 'number',
					label: 'Blue',
					id: 'bVal',
					tooltip: 'Sets the blue gain, 192 is the default',
					min: 0,
					max: 255,
					default: 192,
					step: 1,
				},
			],
			callback: async (event) => {
				// TODO: Use queues to be more efficient
				self.VISCA.send(camId + '\x01\x04\x35\x05\xFF')
				setTimeout(() => {
					if (event.options.rSet) {
						// Set Red Gain
						const r = parseInt(event.options.rVal)
							.toString(16)
							.padStart(2, '0')
							.split('')
							.map((x) => String.fromCharCode(parseInt(x, 16)))
						self.VISCA.send(camId + '\x01\x04\x43\x00\x00' + r[0] + r[1] + '\xFF')
					}
					setTimeout(() => {
						if (event.options.bSet) {
							// Set Blue Gain
							const b = parseInt(event.options.bVal)
								.toString(16)
								.padStart(2, '0')
								.split('')
								.map((x) => String.fromCharCode(parseInt(x, 16)))
							self.VISCA.send(camId + '\x01\x04\x44\x00\x00' + b[0] + b[1] + '\xFF')
						}
					}, 50)
				}, 50)
			},
		},
		wbOffsetAdjust: {
			models: CAP_ADVANCED,
			name: 'White Balance - Offset Adjust (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					default: '3',
					choices: [
						{ id: '1', label: 'Up (more red)' },
						{ id: '2', label: 'Down (more blue)' },
						{ id: '3', label: 'Reset' },
					],
				},
			],
			callback: async (event) => {
				switch (event.options.val) {
					case '1':
						self.VISCA.send(camId + '\x01\x7E\x01\x2E\x00\x02\xFF')
						break
					case '2':
						self.VISCA.send(camId + '\x01\x7E\x01\x2E\x00\x03\xFF')
						break
					case '3':
						self.VISCA.send(camId + '\x01\x7E\x01\x2E\x00\x00\xFF')
						break
				}
			},
		},
		wbOffsetDirect: {
			models: CAP_ADVANCED,
			name: 'White Balance - Offset Direct',
			options: [
				{
					type: 'dropdown',
					label: 'WB Offset (-7 to +7)',
					id: 'val',
					choices: [
						{ id: '0E', label: '+7' },
						{ id: '0D', label: '+6' },
						{ id: '0C', label: '+5' },
						{ id: '0B', label: '+4' },
						{ id: '0A', label: '+3' },
						{ id: '09', label: '+2' },
						{ id: '08', label: '+1' },
						{ id: '07', label: '0' },
						{ id: '06', label: '-1' },
						{ id: '05', label: '-2' },
						{ id: '04', label: '-3' },
						{ id: '03', label: '-4' },
						{ id: '02', label: '-5' },
						{ id: '01', label: '-6' },
						{ id: '00', label: '-7' },
					],
					default: '07',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16) & 0x0f
				self.VISCA.send(camId + '\x01\x7E\x01\x2E\x01' + String.fromCharCode(val) + '\xFF')
			},
		},
		wbSpeedDirect: {
			models: CAP_ADVANCED,
			name: 'White Balance Speed Direct',
			options: [
				{
					type: 'dropdown',
					label: 'WB Speed',
					id: 'val',
					choices: [
						{ id: '1', label: '1 (Slow)' },
						{ id: '2', label: '2' },
						{ id: '3', label: '3' },
						{ id: '4', label: '4' },
						{ id: '5', label: '5 (Fast)' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x56' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		chromaSuppress: {
			models: CAP_X400_X1000,
			name: 'Chroma Suppress',
			options: [
				{
					type: 'dropdown',
					label: 'Chroma Suppress Level',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: '1 (Weak)' },
						{ id: '2', label: '2' },
						{ id: '3', label: '3 (Strong)' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x5F' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		colorMatrixSelect: {
			models: CAP_X400_ONLY,
			name: 'Color Matrix Select',
			options: [
				{
					type: 'dropdown',
					label: 'Color Matrix',
					id: 'val',
					choices: [
						{ id: '2', label: 'STD' },
						{ id: '3', label: 'OFF' },
						{ id: '4', label: 'High SAT' },
						{ id: '5', label: 'FL Light' },
						{ id: '6', label: 'Movie' },
						{ id: '7', label: 'Still' },
						{ id: '8', label: 'Cinema' },
						{ id: '9', label: 'Pro' },
						{ id: 'A', label: 'ITU709' },
						{ id: 'B', label: 'B&W' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x3D' + String.fromCharCode(parseInt(event.options.val, 16) & 0x0f) + '\xFF',
				)
			},
		},
		colorLevelAdjust: {
			models: CAP_X400_X1000,
			name: 'Color Level Adjust (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
						{ id: '0', label: 'Reset' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x09' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		colorLevelDirect: {
			models: CAP_X400_X1000,
			name: 'Color Level Direct',
			options: [
				{
					type: 'number',
					label: 'Color Level (0-14)',
					id: 'val',
					min: 0,
					max: 14,
					default: 7,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x04\x49\x00\x00\x00' + String.fromCharCode(val) + '\xFF')
			},
		},
		colorGainDirect: {
			models: CAP_BRIGHTNESS,
			name: 'Color Gain Direct (per-color)',
			options: [
				{
					type: 'dropdown',
					label: 'Color',
					id: 'color',
					choices: [
						{ id: '0', label: 'Master' },
						{ id: '1', label: 'R' },
						{ id: '2', label: 'G' },
						{ id: '3', label: 'B' },
						{ id: '4', label: 'Cyan' },
						{ id: '5', label: 'Magenta' },
						{ id: '6', label: 'Yellow' },
					],
					default: '0',
				},
				{
					type: 'number',
					label: 'Gain (0-14, default 7)',
					id: 'val',
					min: 0,
					max: 14,
					default: 7,
				},
			],
			callback: async (event) => {
				const color = parseInt(event.options.color) & 0x0f
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x04\x49\x00\x00' + String.fromCharCode(color) + String.fromCharCode(val) + '\xFF')
			},
		},
		colorPhaseAdjust: {
			models: CAP_X400_X1000,
			name: 'Color Phase Adjust (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
						{ id: '0', label: 'Reset' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x0F' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		colorPhaseDirect: {
			models: CAP_X400_X1000,
			name: 'Color Phase Direct',
			options: [
				{
					type: 'dropdown',
					label: 'Color Phase (-7 to +7)',
					id: 'val',
					choices: [
						{ id: '0E', label: '+7' },
						{ id: '0D', label: '+6' },
						{ id: '0C', label: '+5' },
						{ id: '0B', label: '+4' },
						{ id: '0A', label: '+3' },
						{ id: '09', label: '+2' },
						{ id: '08', label: '+1' },
						{ id: '07', label: '0' },
						{ id: '06', label: '-1' },
						{ id: '05', label: '-2' },
						{ id: '04', label: '-3' },
						{ id: '03', label: '-4' },
						{ id: '02', label: '-5' },
						{ id: '01', label: '-6' },
						{ id: '00', label: '-7' },
					],
					default: '07',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16) & 0x0f
				self.VISCA.send(camId + '\x01\x04\x4F\x00\x00\x00' + String.fromCharCode(val) + '\xFF')
			},
		},
		colorHueDirect: {
			models: CAP_BRIGHTNESS,
			name: 'Color Hue Direct (per-color)',
			options: [
				{
					type: 'dropdown',
					label: 'Color',
					id: 'color',
					choices: [
						{ id: '0', label: 'Master' },
						{ id: '1', label: 'R' },
						{ id: '2', label: 'G' },
						{ id: '3', label: 'B' },
						{ id: '4', label: 'Cyan' },
						{ id: '5', label: 'Magenta' },
						{ id: '6', label: 'Yellow' },
					],
					default: '0',
				},
				{
					type: 'number',
					label: 'Hue (0-14, default 7)',
					id: 'val',
					min: 0,
					max: 14,
					default: 7,
				},
			],
			callback: async (event) => {
				const color = parseInt(event.options.color) & 0x0f
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x04\x4F\x00\x00' + String.fromCharCode(color) + String.fromCharCode(val) + '\xFF')
			},
		},
		gammaSelect: {
			models: CAP_X400_X1000,
			name: 'Gamma Select',
			options: [
				{
					type: 'dropdown',
					label: 'Gamma',
					id: 'val',
					choices: [
						{ id: '0', label: 'STD' },
						{ id: '1', label: 'Straight' },
						{ id: '2', label: 'Pattern' },
						{ id: '8', label: 'Movie' },
						{ id: '9', label: 'Still' },
						{ id: 'A', label: 'CINE1' },
						{ id: 'B', label: 'CINE2' },
						{ id: 'C', label: 'CINE3' },
						{ id: 'D', label: 'CINE4' },
						{ id: 'E', label: 'ITU709' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x5B' + String.fromCharCode(parseInt(event.options.val, 16) & 0x0f) + '\xFF')
			},
		},
		gammaLevelDirect: {
			models: CAP_X400_X1000,
			name: 'Gamma Level Direct',
			options: [
				{
					type: 'number',
					label: 'Gamma Level (-7 to +7)',
					id: 'val',
					min: -7,
					max: 7,
					default: 0,
				},
			],
			callback: async (event) => {
				setSteppedPictureLevel(self, camId, 'gammaLevel', event.options.val)
			},
		},
		gammaLevelAdjust: {
			models: CAP_X400_X1000,
			name: 'Gamma Level Adjust (up/down/reset)',
			options: [ADJUST_UP_DOWN_RESET],
			callback: async (event) => {
				adjustSteppedPictureSetting(self, camId, 'gammaLevel', event.options.val)
			},
		},
		kneeSetting: {
			models: CAP_X400_X1000,
			name: 'Knee Setting (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Knee Setting On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.kneeSetting === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x7E\x01\x6D\x02\xFF')
					self.state.kneeSetting = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x7E\x01\x6D\x03\xFF')
					self.state.kneeSetting = 'Off'
				}
				self.updateVariables()
			},
		},
		kneeMode: {
			models: CAP_X400_X1000,
			name: 'Knee Mode (Auto/Manual)',
			options: [
				{
					type: 'dropdown',
					label: 'Knee Mode',
					id: 'val',
					choices: [
						{ id: '0', label: 'Auto' },
						{ id: '4', label: 'Manual' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x01\x54' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
				self.state.kneeMode = event.options.val === '4' ? 'Manual' : 'Auto'
				self.updateVariables()
			},
		},
		detailLevelDirect: {
			models: CAP_ADVANCED,
			name: 'Detail Level Direct',
			options: [
				{
					type: 'number',
					label: 'Detail Level (0-15)',
					id: 'val',
					min: 0,
					max: 15,
					default: 4,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0xff
				let cmd = Buffer.from(camId + '\x01\x04\x42\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((val >> 4) & 0x0f, 6)
				cmd.writeUInt8(val & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		detailSettingOnOff: {
			models: CAP_FR7_AM7,
			name: 'Detail Setting (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off (Auto)' },
						{ id: '1', label: 'On (Manual)' },
						{ id: '2', label: 'Toggle' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.detailMode === 'Manual' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x7E\x01\x60\x02\xFF')
					self.state.detailMode = 'Manual'
				} else {
					self.VISCA.send(camId + '\x01\x7E\x01\x60\x03\xFF')
					self.state.detailMode = 'Auto'
				}
				self.updateVariables()
				self.VISCA.sendLowPriorityInquiry('097e0160')
			},
		},
		detailSettings: {
			models: CAP_ADVANCED,
			name: 'Detail Sub-settings',
			options: [
				{
					type: 'dropdown',
					label: 'Setting',
					id: 'setting',
					choices: [
						{ id: '01', label: 'Detail Mode' },
						{ id: '02', label: 'Detail Bandwidth' },
						{ id: '03', label: 'Crispening' },
						{ id: '04', label: 'HV Balance' },
						{ id: '05', label: 'BW Balance' },
						{ id: '06', label: 'Limit' },
						{ id: '07', label: 'Highlight Detail' },
						{ id: '08', label: 'Super Low' },
					],
					default: '01',
				},
				{
					type: 'number',
					label: 'Value',
					id: 'val',
					tooltip:
						'Mode: 0=Auto,1=Manual | Bandwidth: 0-4 | Crispening: 0-7 | HV Balance: 5-9 | BW Balance: 0-4 | Limit: 0-7 | Highlight Detail: 0-4 | Super Low: 0-7',
					min: 0,
					max: 9,
					default: 0,
				},
			],
			callback: async (event) => {
				const setting = parseInt(event.options.setting, 16) & 0x0f
				const val = parseInt(event.options.val) & 0x0f
				self.VISCA.send(camId + '\x01\x05\x42' + String.fromCharCode(setting) + String.fromCharCode(val) + '\xFF')
			},
		},
		blackLevelAdjust: {
			models: CAP_X400_X1000,
			name: 'Black Level Adjust (up/down/reset)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
						{ id: '0', label: 'Reset' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x15' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		blackLevelDirect: {
			models: CAP_X400_X1000,
			name: 'Black Level Direct',
			options: [
				{
					type: 'number',
					label: 'Black Level (-48 to +48)',
					id: 'val',
					min: -48,
					max: 48,
					default: 0,
				},
			],
			callback: async (event) => {
				// Shown as -48..+48 (matches the camera's web UI); sent as 00-60 with 30 = 0
				const level = Math.max(-48, Math.min(48, parseInt(event.options.val) || 0))
				const raw = level + 48
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x45\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 4) & 0x0f, 5)
				cmd.writeUInt8(raw & 0x0f, 6)
				self.VISCA.send(cmd)
				self.state.blackLevel = level
				self.updateVariables()
			},
		},
		pictureProfile: {
			models: CAP_X400_X1000,
			name: 'Picture Profile Select',
			options: [
				{
					type: 'dropdown',
					label: 'Picture Profile',
					id: 'val',
					choices: [
						{ id: '0', label: 'PP1' },
						{ id: '1', label: 'PP2' },
						{ id: '2', label: 'PP3' },
						{ id: '3', label: 'PP4' },
						{ id: '4', label: 'PP5' },
						{ id: '5', label: 'PP6' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x5F' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		colorMatrixCorrection: {
			models: CAP_X400_ONLY,
			name: 'Color Matrix Correction',
			options: [
				{
					type: 'dropdown',
					label: 'Channel',
					id: 'channel',
					choices: [
						{ id: '7A', label: 'R-G' },
						{ id: '7B', label: 'R-B' },
						{ id: '7C', label: 'G-R' },
						{ id: '7D', label: 'G-B' },
						{ id: '7E', label: 'B-R' },
						{ id: '7F', label: 'B-G' },
					],
					default: '7A',
				},
				{
					type: 'number',
					label: 'Value (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
				},
			],
			callback: async (event) => {
				const raw = (parseInt(event.options.val) + 99) & 0xff
				const channelByte = parseInt(event.options.channel, 16) & 0xff
				let cmd = Buffer.from(camId + '\x01\x7E\x01\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8(channelByte, 4)
				cmd.writeUInt8((raw >> 4) & 0x0f, 5)
				cmd.writeUInt8(raw & 0x0f, 6)
				self.VISCA.send(cmd)
			},
		},
		gammaPatternDirect: {
			models: CAP_X400_X1000,
			name: 'Gamma Pattern Direct',
			options: [
				{
					type: 'number',
					label: 'Pattern (1-512)',
					id: 'val',
					min: 1,
					max: 512,
					default: 1,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0xfff
				self.VISCA.send(
					camId +
						'\x01\x05\x5B' +
						String.fromCharCode((val >> 8) & 0x0f) +
						String.fromCharCode((val >> 4) & 0x0f) +
						String.fromCharCode(val & 0x0f) +
						'\xFF',
				)
			},
		},
		gammaOffsetDirect: {
			models: CAP_X400_X1000,
			name: 'Gamma Offset Direct',
			options: [
				{
					type: 'dropdown',
					label: 'Polarity',
					id: 'polarity',
					choices: [
						{ id: '0', label: '+' },
						{ id: '1', label: '−' },
					],
					default: '0',
				},
				{
					type: 'number',
					label: 'Width (0-64)',
					id: 'width',
					min: 0,
					max: 64,
					default: 0,
				},
			],
			callback: async (event) => {
				const pol = parseInt(event.options.polarity) & 0x0f
				const width = parseInt(event.options.width) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x04\x1E\x00\x00\x00' +
						String.fromCharCode(pol) +
						String.fromCharCode((width >> 4) & 0x0f) +
						String.fromCharCode(width & 0x0f) +
						'\xFF',
				)
			},
		},
		kneeSlopeDirect: {
			models: CAP_X400_X1000,
			name: 'Knee Slope Direct',
			options: [
				{
					type: 'number',
					label: 'Knee Slope (-7 to +7)',
					id: 'val',
					min: -7,
					max: 7,
					default: 0,
				},
			],
			callback: async (event) => {
				setSteppedPictureLevel(self, camId, 'kneeSlope', event.options.val)
			},
		},
		kneeSlopeAdjust: {
			models: CAP_X400_X1000,
			name: 'Knee Slope Adjust (up/down/reset)',
			options: [ADJUST_UP_DOWN_RESET],
			callback: async (event) => {
				adjustSteppedPictureSetting(self, camId, 'kneeSlope', event.options.val)
			},
		},
		kneePointDirect: {
			models: CAP_X400_X1000,
			name: 'Knee Point Direct',
			options: [
				{
					type: 'number',
					label: 'Knee Point (0-12)',
					id: 'val',
					min: 0,
					max: 12,
					default: 6,
				},
			],
			callback: async (event) => {
				sendSteppedPictureSetting(self, camId, 'kneePoint', parseInt(event.options.val))
			},
		},
		kneePointAdjust: {
			models: CAP_X400_X1000,
			name: 'Knee Point Adjust (up/down/reset)',
			options: [ADJUST_UP_DOWN_RESET],
			callback: async (event) => {
				adjustSteppedPictureSetting(self, camId, 'kneePoint', event.options.val)
			},
		},
		blackGammaLevel: {
			models: CAP_X400_X1000,
			name: 'Black Gamma Level Direct',
			options: [
				{
					type: 'number',
					label: 'Black Gamma Level (-7 to +7)',
					id: 'val',
					min: -7,
					max: 7,
					default: 0,
				},
			],
			callback: async (event) => {
				setSteppedPictureLevel(self, camId, 'blackGammaLevel', event.options.val)
			},
		},
		blackGammaLevelAdjust: {
			models: CAP_X400_X1000,
			name: 'Black Gamma Level Adjust (up/down/reset)',
			options: [ADJUST_UP_DOWN_RESET],
			callback: async (event) => {
				adjustSteppedPictureSetting(self, camId, 'blackGammaLevel', event.options.val)
			},
		},
		blackGammaRange: {
			models: CAP_X400_X1000,
			name: 'Black Gamma Range',
			options: [
				{
					type: 'dropdown',
					label: 'Range',
					id: 'val',
					choices: [
						{ id: '0', label: 'Low' },
						{ id: '1', label: 'Mid' },
						{ id: '2', label: 'High' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x05\x5C' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		// FR7 White Balance extended
		presetWhiteDirect: {
			models: CAP_FR7_AM7,
			name: 'Preset White Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'Color Temperature (2000-15000 K)',
					id: 'val',
					min: 2000,
					max: 15000,
					default: 5600,
				},
			],
			callback: async (event) => {
				const val = Math.min(Math.max(parseInt(event.options.val), 2000), 15000)
				let cmd = Buffer.from(camId + '\x01\x05\x43\x01\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((val >> 12) & 0x0f, 5)
				cmd.writeUInt8((val >> 8) & 0x0f, 6)
				cmd.writeUInt8((val >> 4) & 0x0f, 7)
				cmd.writeUInt8(val & 0x0f, 8)
				self.VISCA.send(cmd)
			},
		},
		tintDirect: {
			models: CAP_FR7_AM7,
			name: 'Tint Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'Tint (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
				},
			],
			callback: async (event) => {
				const raw = (parseInt(event.options.val) + 99) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x05\x44\x02\x00\x00' +
						String.fromCharCode((raw >> 4) & 0x0f) +
						String.fromCharCode(raw & 0x0f) +
						'\xFF',
				)
			},
		},
		offsetColorTempDirect: {
			models: CAP_FR7_AM7,
			name: 'Offset Color Temp Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'Offset Color Temp (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
				},
			],
			callback: async (event) => {
				const raw = (parseInt(event.options.val) + 99) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x05\x45\x00\x00\x00' +
						String.fromCharCode((raw >> 4) & 0x0f) +
						String.fromCharCode(raw & 0x0f) +
						'\xFF',
				)
			},
		},
		offsetTintDirect: {
			models: CAP_FR7_AM7,
			name: 'Offset Tint Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'Offset Tint (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
				},
			],
			callback: async (event) => {
				const raw = (parseInt(event.options.val) + 99) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x05\x46\x00\x00\x00' +
						String.fromCharCode((raw >> 4) & 0x0f) +
						String.fromCharCode(raw & 0x0f) +
						'\xFF',
				)
			},
		},
		// FR7 Master/R/B Black and Gain
		masterBlackDirect: {
			models: CAP_FR7_AM7,
			name: 'Master Black Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'Master Black (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				// 0x0000 = -99.0, 0x03DE = 0.0, 0x07BC = +99.0
				const raw = Math.round((parseFloat(event.options.val) + 99) * 10) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x05\x48\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 12) & 0x0f, 4)
				cmd.writeUInt8((raw >> 8) & 0x0f, 5)
				cmd.writeUInt8((raw >> 4) & 0x0f, 6)
				cmd.writeUInt8(raw & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		rGainDirect: {
			models: CAP_FR7_AM7,
			name: 'R Gain Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'R Gain (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const raw = Math.round((parseFloat(event.options.val) + 99) * 10) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x46\x02\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 12) & 0x0f, 5)
				cmd.writeUInt8((raw >> 8) & 0x0f, 6)
				cmd.writeUInt8((raw >> 4) & 0x0f, 7)
				cmd.writeUInt8(raw & 0x0f, 8)
				self.VISCA.send(cmd)
			},
		},
		bGainDirect: {
			models: CAP_FR7_AM7,
			name: 'B Gain Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'B Gain (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const raw = Math.round((parseFloat(event.options.val) + 99) * 10) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x56\x02\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 12) & 0x0f, 5)
				cmd.writeUInt8((raw >> 8) & 0x0f, 6)
				cmd.writeUInt8((raw >> 4) & 0x0f, 7)
				cmd.writeUInt8(raw & 0x0f, 8)
				self.VISCA.send(cmd)
			},
		},
		rBlackDirect: {
			models: CAP_FR7_AM7,
			name: 'R Black Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'R Black (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const raw = Math.round((parseFloat(event.options.val) + 99) * 10) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x43\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 12) & 0x0f, 4)
				cmd.writeUInt8((raw >> 8) & 0x0f, 5)
				cmd.writeUInt8((raw >> 4) & 0x0f, 6)
				cmd.writeUInt8(raw & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		bBlackDirect: {
			models: CAP_FR7_AM7,
			name: 'B Black Direct (FR7)',
			options: [
				{
					type: 'number',
					label: 'B Black (-99 to +99)',
					id: 'val',
					min: -99,
					max: 99,
					default: 0,
					step: 0.1,
				},
			],
			callback: async (event) => {
				const raw = Math.round((parseFloat(event.options.val) + 99) * 10) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x44\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((raw >> 12) & 0x0f, 4)
				cmd.writeUInt8((raw >> 8) & 0x0f, 5)
				cmd.writeUInt8((raw >> 4) & 0x0f, 6)
				cmd.writeUInt8(raw & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
	}
}

function getPresetActionDefinitions(self, camId) {
	const CHOICES = self.choices
	return {
		savePset: {
			name: 'Save Preset',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Number.',
					id: 'val',
					choices: CHOICES.PRESET,
				},
			],
			callback: async (event) => {
				const presetNumber = event.options.val === 'ps' ? self.state.presetSelector - 1 : event.options.val - 1
				self.VISCA.send(camId + '\x01\x04\x3F\x01' + String.fromCharCode(presetNumber & 0xff) + '\xFF')
			},
		},
		recallPset: {
			name: 'Recall Preset',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Number',
					id: 'val',
					choices: CHOICES.PRESET,
				},
			],
			callback: async (event) => {
				const presetNumber = event.options.val === 'ps' ? self.state.presetSelector - 1 : event.options.val - 1
				self.VISCA.send(camId + '\x01\x04\x3F\x02' + String.fromCharCode(presetNumber & 0xff) + '\xFF')
				self.state.lastPresetUsed = presetNumber + 1
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		speedPset: {
			name: 'Preset Drive Speed (individual)',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Nr.',
					id: 'val',
					choices: CHOICES.PRESET,
				},
				{
					type: 'dropdown',
					label: 'speed setting',
					id: 'speed',
					choices: CHOICES.SPEED,
				},
			],
			callback: async (event) => {
				const presetNumber = event.options.val === 'ps' ? self.state.presetSelector - 1 : event.options.val - 1
				self.VISCA.send(
					camId +
						'\x01\x7E\x01\x0B' +
						String.fromCharCode(presetNumber & 0xff) +
						String.fromCharCode(parseInt(event.options.speed, 16) & 0xff) +
						'\xFF',
				)
			},
		},
		setPresetSelector: {
			name: 'Set Preset Selector',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Number',
					id: 'val',
					choices: CHOICES.PRESET,
				},
			],
			callback: async (event) => {
				self.state.presetSelector = event.options.val
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		modifyPresetSelector: {
			name: 'Modify Preset Selector',
			options: [
				{
					type: 'dropdown',
					label: 'Modify by (numbers -63 to 63 are valid)',
					id: 'val',
					choices: [
						{ id: '10', label: 'Increase by 10' },
						{ id: '1', label: 'Increase by 1' },
						{ id: '-1', label: 'Decrease by 1' },
						{ id: '-10', label: 'Decrease by 10' },
					],
					default: '1',
					allowCustom: true,
					regex: '/^(-?6[0-3]|-?[0-5]?[0-9])$/',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val)
				if (val % 10) {
					self.state.presetSelector = ((self.state.presetSelector - 1 + (val % 64) + 64) % 64) + 1
				} else {
					// user has selected 10 based numbers, expectation is to wrap in increments of 10, not mod 64
					let r = self.state.presetSelector + val
					if (r < -5) {
						r += 70
					} else if (r < 1) {
						r += 60
					} else if (r > 70) {
						r -= 70
					} else if (r > 64) {
						r -= 60
					}
					self.state.presetSelector = r
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		presetSpeedSelect: {
			models: CAP_X400_X40UH,
			name: 'Preset Speed Select (Compatible/Separate/Common)',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Speed Mode',
					id: 'val',
					choices: [
						{ id: '0', label: 'Compatible' },
						{ id: '1', label: 'Separate' },
						{ id: '2', label: 'Common' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x1B' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		presetSpeedCommon: {
			models: CAP_X400_CORE_X40UH,
			name: 'Preset Drive Speed (common)',
			options: [
				{
					type: 'dropdown',
					label: 'Speed',
					id: 'speed',
					choices: CHOICES.SPEED,
					default: getIdOfDefault(CHOICES.SPEED),
				},
			],
			callback: async (event) => {
				const speed = parseInt(event.options.speed, 16) & 0xff
				let cmd = Buffer.from(camId + '\x01\x7E\x04\x1C\x00\x00\xFF', 'binary')
				cmd.writeUInt8((speed >> 4) & 0x0f, 5)
				cmd.writeUInt8(speed & 0x0f, 6)
				self.VISCA.send(cmd)
			},
		},
		presetMode: {
			models: CAP_X400_X1000_NO_H780,
			name: 'Preset Mode (Mode1/Mode2/Trace)',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Mode',
					id: 'val',
					choices: [
						{ id: '00', label: 'Mode 1' },
						{ id: '01', label: 'Mode 2' },
						{ id: '10', label: 'Trace' },
					],
					default: '00',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x04\x3D' + String.fromCharCode(parseInt(event.options.val, 16) & 0xff) + '\xFF',
				)
			},
		},
	}
}

function getMiscActionDefinitions(self, camId) {
	const CHOICES = self.choices
	return {
		cameraPower: {
			name: 'Camera Power (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'On / Off',
					id: 'val',
					choices: [
						{ id: '03', label: 'Off' },
						{ id: '02', label: 'On' },
						{ id: 'toggle', label: 'Toggle' },
					],
				},
			],
			callback: async (event) => {
				let val = event.options.val
				if (val == 'toggle') val = self.state.power === 'On' ? '03' : '02'
				self.VISCA.send(camId + '\x01\x04\x00' + String.fromCharCode(parseInt(val, 16) & 0xff) + '\xFF')
			},
		},
		tally: {
			models: CAP_TALLY,
			name: 'Tally',
			options: [
				{
					type: 'dropdown',
					label: 'Mode',
					id: 'mode',
					choices: [
						{ id: 'toggle', label: 'Toggle' },
						{ id: 'on', label: 'On (with keepalive)' },
						{ id: 'off', label: 'Off' },
					],
					default: 'toggle',
				},
				{
					type: 'dropdown',
					label: 'Color',
					id: 'color',
					choices: isFr7Model(self)
						? self?.config?.model === '051F'
							? [
									{ id: 'red', label: 'Red' },
									{ id: 'green', label: 'Green' },
									{ id: 'yellow', label: 'Yellow' },
								]
							: [
									{ id: 'red', label: 'Red' },
									{ id: 'green', label: 'Green' },
								]
						: [{ id: 'red', label: 'Red' }],
					default: 'red',
				},
			],
			callback: async (event) => {
				const color = event.options.color ?? 'red'
				let mode = event.options.mode
				if (mode === 'toggle') {
					const stateKey = color === 'green' ? 'tallyGreen' : color === 'yellow' ? 'tallyYellow' : 'tallyRed'
					mode = self.state[stateKey] === 'On' ? 'off' : 'on'
				}
				if (mode === 'on') {
					self.startTallyKeepalive(color)
				} else {
					self.stopTallyKeepalive(color)
				}
			},
		},
		menu: {
			name: 'Menu (on/off/enter)',
			options: [
				{
					type: 'dropdown',
					label: 'On / Off (back) or Enter',
					id: 'val',
					choices: [
						{ id: '1', label: 'On or Back (toggle)' },
						{ id: '2', label: 'Enter' },
					],
				},
			],
			callback: async (event) => {
				if (event.options.val == 1) {
					self.VISCA.send(camId + '\x01\x06\x06\x10\xFF')
				} else {
					self.VISCA.send(camId + '\x01\x7E\x01\x02\x00\x01\xFF')
				}
			},
		},
		latency: {
			models: CAP_ALL_CAMERAS,
			name: 'Video Latency (normal/low)',
			options: [
				{
					type: 'dropdown',
					label: 'Latency',
					id: 'val',
					choices: [
						{ id: '03', label: 'Normal' },
						{ id: '02', label: 'Low Latency (disables digital zoom)' },
					],
					default: '03',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x01\x5A' + String.fromCharCode(parseInt(event.options.val, 16)) + '\xFF')
			},
		},
		buttonFeedback: {
			name: 'Button Feedback (highlight/clear)',
			options: [
				{
					type: 'dropdown',
					label: 'highlight/clear',
					id: 'bol',
					choices: [
						{ id: 1, label: 'Highlight' },
						{ id: 0, label: 'Clear' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.state.heldThresholdReached = parseInt(event.options.bol)
				self.checkAllFeedbacks()
			},
		},
		internalRecording: {
			models: CAP_ALL_CAMERAS,
			name: 'Recording Button (press/release)',
			options: [
				{
					type: 'dropdown',
					label: 'Press/Release',
					id: 'bol',
					choices: [
						{ id: 1, label: 'Press' },
						{ id: 0, label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				if (event.options.bol == 1) {
					self.VISCA.send(camId + '\x01\x7E\x04\x1D\x01\xFF')
				} else {
					self.VISCA.send(camId + '\x01\x7E\x04\x1D\x00\xFF')
					if (isFr7Model(self)) {
						self.VISCA.send(camId + '\x09\x7E\x04\x1E\xFF', self.VISCA.inquiry)
					}
				}
			},
		},
		overrideViscaId: {
			models: CAP_ALL_CAMERAS,
			name: 'Override VISCA ID (serial only)',
			description: 'Override the VISCA ID for this instance',
			options: [
				{
					type: 'dropdown',
					label: 'VISCA ID',
					id: 'id',
					choices: [
						{ id: 'c', label: 'Use Id from Config' },
						{ id: '81', label: 'ViscaId 1' },
						{ id: '82', label: 'ViscaId 2' },
						{ id: '83', label: 'ViscaId 3' },
						{ id: '84', label: 'ViscaId 4' },
						{ id: '85', label: 'ViscaId 5' },
						{ id: '86', label: 'ViscaId 6' },
						{ id: '87', label: 'ViscaId 7' },
					],
					default: 'c',
				},
			],
			callback: async (event) => {
				if (event.options.id == 'c') {
					self.log('info', 'VISCA ID Override: Restored to config.id')
					self.state.viscaId = self.config.id
				} else {
					self.log('info', 'VISCA ID Override: ' + event.options.id)
					self.state.viscaId = parseInt(event.options.id, 16)
				}
				self.setVariableValues({ viscaId: self.state.viscaId })
				self.setActionDefinitions(getActionDefinitions(self))
			},
		},
		flickerCancel: {
			models: CAP_X400_X40UH,
			name: 'Flicker Cancel (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Flicker Cancel On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.flickerCancel === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x32\x02\xFF')
					self.state.flickerCancel = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x32\x03\xFF')
					self.state.flickerCancel = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		imageStabilizer: {
			models: CAP_X400_X40UH_SE,
			name: 'Image Stabilizer (on/off/hold)',
			options: [
				{
					type: 'dropdown',
					label: 'Image Stabilizer',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
						{ id: '3', label: 'Hold (SRG-300H)' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.imageStabilizer === 'On' ? '0' : '1'
				if (val == '3') {
					self.VISCA.send(camId + '\x01\x04\x34\x00\xFF')
					self.state.imageStabilizerHold = 'Hold'
				} else if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x34\x02\xFF')
					self.state.imageStabilizer = 'On'
					self.state.imageStabilizerHold = 'Off'
				} else {
					self.VISCA.send(camId + '\x01\x04\x34\x03\xFF')
					self.state.imageStabilizer = 'Off'
					self.state.imageStabilizerHold = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		highResolution: {
			models: CAP_X400_X40UH,
			name: 'High Resolution (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'High Resolution On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.highResolution === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x52\x02\xFF')
					self.state.highResolution = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x52\x03\xFF')
					self.state.highResolution = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		ICR: {
			models: CAP_ICR,
			name: 'ICR / Night Mode (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'ICR On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off (Day)' },
						{ id: '1', label: 'On (Night)' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.IRCutFilter === 'On' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x01\x02\xFF')
					self.state.IRCutFilter = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x01\x03\xFF')
					self.state.IRCutFilter = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		autoICR: {
			models: CAP_X400_X40UH_SE,
			name: 'Auto ICR (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Auto ICR On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				let val = event.options.bol
				if (val == '2') val = self.state.IRCutFilterAuto === 'Auto' ? '0' : '1'
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x51\x02\xFF')
					self.state.IRCutFilterAuto = 'Auto'
				} else {
					self.VISCA.send(camId + '\x01\x04\x51\x03\xFF')
					self.state.IRCutFilterAuto = 'Manual'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		imgFlip: {
			models: CAP_X400_CORE_X40UH,
			name: 'Image Flip (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Image Flip On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				const val = event.options.bol
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x66\x02\xFF')
					self.state.imageFlip = 'On'
				} else {
					self.VISCA.send(camId + '\x01\x04\x66\x03\xFF')
					self.state.imageFlip = 'Off'
				}
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		colorBar: {
			models: CAP_X400_X1000,
			name: 'Color Bar (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Color Bar On/Off',
					id: 'bol',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
						{ id: '2', label: 'Toggle' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				const val = event.options.bol
				if (val == '1') {
					self.VISCA.send(camId + '\x01\x04\x7D\x02\xFF')
				} else {
					self.VISCA.send(camId + '\x01\x04\x7D\x03\xFF')
				}
			},
		},
		ptzTrace: {
			models: CAP_X400_X1000_NO_H780,
			name: 'PTZ Trace',
			options: [
				{
					type: 'dropdown',
					label: 'Operation',
					id: 'op',
					choices: [
						{ id: 'recStart', label: 'Record Start' },
						{ id: 'recStop', label: 'Record Stop' },
						{ id: 'playPrepare', label: 'Play Prepare' },
						{ id: 'playStart', label: 'Play Start' },
						{ id: 'delete', label: 'Delete' },
					],
					default: 'playPrepare',
				},
				{
					type: 'number',
					label: 'Trace Number (0-15)',
					id: 'num',
					min: 0,
					max: 15,
					default: 0,
				},
			],
			callback: async (event) => {
				const num = parseInt(event.options.num) & 0x0f
				switch (event.options.op) {
					case 'recStart':
						self.VISCA.send(camId + '\x01\x7E\x04\x20\x00' + String.fromCharCode(num) + '\x02\xFF')
						break
					case 'recStop':
						self.VISCA.send(camId + '\x01\x7E\x04\x20\x00\x00\x03\xFF')
						break
					case 'playPrepare':
						self.VISCA.send(camId + '\x01\x7E\x04\x20\x01' + String.fromCharCode(num) + '\x01\xFF')
						break
					case 'playStart':
						self.VISCA.send(camId + '\x01\x7E\x04\x20\x01\x00\x02\xFF')
						break
					case 'delete':
						self.VISCA.send(camId + '\x01\x7E\x04\x20\x02' + String.fromCharCode(num) + '\x00\xFF')
						break
				}
			},
		},
		ptLimit: {
			models: CAP_ADVANCED,
			name: 'Pan/Tilt Limit (set/clear)',
			options: [
				{
					type: 'dropdown',
					label: 'Action',
					id: 'action',
					choices: [
						{ id: 'set', label: 'Set' },
						{ id: 'clear', label: 'Clear' },
					],
					default: 'set',
				},
				{
					type: 'dropdown',
					label: 'Corner',
					id: 'corner',
					choices: [
						{ id: '1', label: 'Up-Right' },
						{ id: '0', label: 'Down-Left' },
					],
					default: '1',
				},
				{
					type: 'number',
					label: 'Pan Position (-8704 to 8704)',
					id: 'pan',
					min: -8704,
					max: 8704,
					default: 0,
				},
				{
					type: 'number',
					label: 'Tilt Position (-1024 to 4608)',
					id: 'tilt',
					min: -1024,
					max: 4608,
					default: 0,
				},
			],
			callback: async (event) => {
				const corner = parseInt(event.options.corner) & 0x0f
				if (event.options.action === 'clear') {
					self.VISCA.send(
						camId + '\x01\x06\x07\x01' + String.fromCharCode(corner) + '\x07\x0F\x0F\x0F\x07\x0F\x0F\x0F\xFF',
					)
					return
				}
				const pan = parseInt(event.options.pan) & 0xffff
				const tilt = parseInt(event.options.tilt) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x06\x07\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8(corner, 4)
				cmd.writeUInt8((pan >> 12) & 0x0f, 5)
				cmd.writeUInt8((pan >> 8) & 0x0f, 6)
				cmd.writeUInt8((pan >> 4) & 0x0f, 7)
				cmd.writeUInt8(pan & 0x0f, 8)
				cmd.writeUInt8((tilt >> 12) & 0x0f, 9)
				cmd.writeUInt8((tilt >> 8) & 0x0f, 10)
				cmd.writeUInt8((tilt >> 4) & 0x0f, 11)
				cmd.writeUInt8(tilt & 0x0f, 12)
				self.VISCA.send(cmd)
			},
		},
		hPhaseAdjust: {
			models: CAP_X400_X1000,
			name: 'H Phase (up/down)',
			options: [
				{
					type: 'dropdown',
					label: 'Adjust',
					id: 'val',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x5B\x00' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
		hPhaseDirect: {
			models: CAP_X400_X1000,
			name: 'H Phase Direct',
			options: [
				{
					type: 'number',
					label: 'H Phase (0-959)',
					id: 'val',
					min: 0,
					max: 959,
					default: 0,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0xfff
				self.VISCA.send(
					camId +
						'\x01\x7E\x01\x5B\x00' +
						String.fromCharCode((val >> 8) & 0x0f) +
						String.fromCharCode((val >> 4) & 0x0f) +
						String.fromCharCode(val & 0x0f) +
						'\xFF',
				)
			},
		},
		osdDirect: {
			models: CAP_X400_X40UH,
			name: 'OSD On/Off',
			options: [
				{
					type: 'dropdown',
					label: 'Output',
					id: 'output',
					choices: [
						{ id: '0', label: 'SDI' },
						{ id: '1', label: 'HDMI' },
					],
					default: '0',
				},
				{
					type: 'dropdown',
					label: 'On/Off',
					id: 'bol',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x76' +
						String.fromCharCode(parseInt(event.options.output) & 0x0f) +
						String.fromCharCode(parseInt(event.options.bol) & 0x0f) +
						'\xFF',
				)
			},
		},
		cameraIdDirect: {
			models: CAP_ADVANCED,
			name: 'Camera ID Direct',
			options: [
				{
					type: 'number',
					label: 'Camera ID (0-65535)',
					id: 'val',
					min: 0,
					max: 65535,
					default: 0,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0xffff
				let cmd = Buffer.from(camId + '\x01\x04\x22\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((val >> 12) & 0x0f, 4)
				cmd.writeUInt8((val >> 8) & 0x0f, 5)
				cmd.writeUInt8((val >> 4) & 0x0f, 6)
				cmd.writeUInt8(val & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		hdmiColorSpace: {
			models: CAP_ADVANCED,
			name: 'HDMI Color Space',
			options: [
				{
					type: 'dropdown',
					label: 'Color Space',
					id: 'val',
					choices: [
						{ id: '0', label: 'YCbCr' },
						{ id: '1', label: 'RGB' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x03\x00' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
		videoFormatSelect: {
			models: CAP_X400_X40UH,
			name: 'Video Format Select',
			options: [
				{
					type: 'textinput',
					label: 'Format code (hex, e.g. 03 = 1080/59.94i)',
					id: 'val',
					default: '00',
					regex: '/^[0-9A-Fa-f]{1,2}$/',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16) & 0xff
				const buf = Buffer.from(camId + '\x01\x7E\x04\x32\x00\x00\xFF', 'binary')
				buf[5] = (val >> 4) & 0x0f
				buf[6] = val & 0x0f
				self.VISCA.send(buf)
			},
		},
		standbyMode: {
			models: CAP_X400_X40UH,
			name: 'Standby Mode',
			options: [
				{
					type: 'dropdown',
					label: 'Mode',
					id: 'val',
					choices: [
						{ id: '2', label: 'Side' },
						{ id: '3', label: 'Neutral' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x50' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		pictureEffect: {
			models: CAP_PICTURE_EFFECT,
			name: 'Picture Effect',
			options: [
				{
					type: 'dropdown',
					label: 'Effect',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '2', label: 'Neg. Art' },
						{ id: '4', label: 'Black & White' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x04\x63' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		irReceive: {
			name: 'IR Receive (on/off/toggle)',
			options: [
				{
					type: 'dropdown',
					label: 'IR Receive',
					id: 'val',
					choices: [
						{ id: '02', label: 'On' },
						{ id: '03', label: 'Off' },
						{ id: '10', label: 'Toggle' },
					],
					default: '02',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x06\x08' + String.fromCharCode(parseInt(event.options.val, 16) & 0xff) + '\xFF')
			},
		},
		colorSystem: {
			models: new Set(['0511', '0604', '0605', '0513']),
			name: 'Color System (HDMI/DVI)',
			options: [
				{
					type: 'dropdown',
					label: 'Color System',
					id: 'val',
					choices: [
						{ id: '0', label: 'HDMI YUV' },
						{ id: '1', label: 'HDMI GBR' },
						{ id: '2', label: 'DVI GBR' },
						{ id: '3', label: 'DVI YUV' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x03\x00' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
		infoDisplay: {
			models: CAP_BRIGHTNESS,
			name: 'Information Display (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'On/Off',
					id: 'val',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x01\x18' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		callMode: {
			models: CAP_X400_ONLY,
			name: 'Preset Call Mode (Freeze/Normal)',
			options: [
				{
					type: 'dropdown',
					label: 'Call Mode',
					id: 'val',
					choices: [
						{ id: '3', label: 'Normal' },
						{ id: '2', label: 'Freeze' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x3B' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		colorBarOverlayName: {
			models: CAP_X400_ONLY,
			name: 'Color Bar Overlay Name (on/off)',
			options: [
				{
					type: 'dropdown',
					label: 'Overlay Name On/Off',
					id: 'bol',
					choices: [
						{ id: '2', label: 'On' },
						{ id: '3', label: 'Off' },
					],
					default: '3',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x77' + String.fromCharCode(parseInt(event.options.bol) & 0x0f) + '\xFF')
			},
		},
		autoIcrThreshold: {
			models: CAP_X400_X40UH,
			name: 'Auto ICR Threshold Direct',
			options: [
				{
					type: 'number',
					label: 'Threshold (0-255)',
					id: 'val',
					min: 0,
					max: 255,
					default: 128,
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val) & 0xff
				let cmd = Buffer.from(camId + '\x01\x04\x21\x00\x00\x00\x00\xFF', 'binary')
				cmd.writeUInt8((val >> 4) & 0x0f, 6)
				cmd.writeUInt8(val & 0x0f, 7)
				self.VISCA.send(cmd)
			},
		},
		tallyLevel: {
			models: CAP_X400_X1000,
			name: 'Tally Level Direct',
			options: [
				{
					type: 'dropdown',
					label: 'Tally Level',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '4', label: 'On (Low)' },
						{ id: '5', label: 'On (High)' },
					],
					default: '5',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId + '\x01\x7E\x01\x0A\x01' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF',
				)
			},
		},
		ndFilter: {
			models: CAP_X1000,
			name: 'ND Filter',
			options: [
				{
					type: 'dropdown',
					label: 'ND Filter',
					id: 'val',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: '1/4' },
						{ id: '2', label: '1/16' },
						{ id: '3', label: '1/64' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x01\x53' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		hdmiVideoFormat: {
			models: CAP_X1000,
			name: 'HDMI Video Format',
			options: [
				{
					type: 'dropdown',
					label: 'Format',
					id: 'val',
					choices: [
						{ id: '00', label: '1080/59.94p' },
						{ id: '02', label: '1080/29.97p' },
						{ id: '03', label: '1080/59.94i' },
						{ id: '04', label: '720/59.94p' },
						{ id: '08', label: '1080/50p' },
						{ id: '0A', label: '1080/25p' },
						{ id: '0B', label: '1080/50i' },
						{ id: '0C', label: '720/50p' },
						{ id: '18', label: '480/59.94p' },
						{ id: '22', label: '4K/29.97p' },
						{ id: '26', label: '4K/25p' },
						{ id: '28', label: '1080/23.98p' },
						{ id: '2A', label: '4K/23.98p' },
					],
					default: '00',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.val, 16) & 0xff
				let cmd = Buffer.from(camId + '\x01\x7E\x01\x1E\x00\x00\xFF', 'binary')
				cmd.writeUInt8((val >> 4) & 0x0f, 5)
				cmd.writeUInt8(val & 0x0f, 6)
				self.VISCA.send(cmd)
			},
		},
		// FR7 specific misc actions
		pushAfMf: {
			models: CAP_FR7_AM7,
			name: 'Push AF / Push MF (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Action',
					id: 'val',
					choices: [
						{ id: '1', label: 'Press' },
						{ id: '0', label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x58' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		ptzAutoFraming: {
			models: CAP_AUTO_FRAMING,
			name: 'PTZ Auto Framing',
			options: [
				{
					type: 'dropdown',
					label: 'Auto Framing',
					id: 'val',
					choices: [
						{ id: '2', label: 'Toggle' },
						{ id: '1', label: 'On' },
						{ id: '0', label: 'Off' },
					],
					default: '2',
				},
			],
			callback: async (event) => {
				let val = parseInt(event.options.val)
				if (val === 2) {
					val = self.state.ptzAutoFraming === 'On' ? 0 : 1
				}
				self.VISCA.send(camId + '\x01\x7E\x04\x3A' + String.fromCharCode(val & 0x0f) + '\xFF')
				self.state.ptzAutoFraming = val === 1 ? 'On' : 'Off'
				self.updateVariables()
				self.checkAllFeedbacks()
			},
		},
		audioLevelControl: {
			models: CAP_FR7_AM7,
			name: 'Audio Level Control (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Channel',
					id: 'channel',
					choices: [
						{ id: '1', label: 'CH1' },
						{ id: '2', label: 'CH2' },
					],
					default: '1',
				},
				{
					type: 'dropdown',
					label: 'Mode',
					id: 'mode',
					choices: [
						{ id: '0', label: 'Manual' },
						{ id: '1', label: 'Auto' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x60' +
						String.fromCharCode(parseInt(event.options.channel) & 0x0f) +
						String.fromCharCode(parseInt(event.options.mode) & 0x0f) +
						'\xFF',
				)
			},
		},
		audioInputLevel: {
			models: CAP_FR7_AM7,
			name: 'Audio Input Level Direct (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Channel',
					id: 'channel',
					choices: [
						{ id: '0', label: 'Master' },
						{ id: '1', label: 'CH1' },
						{ id: '2', label: 'CH2' },
					],
					default: '0',
				},
				{
					type: 'number',
					label: 'Level (0-99)',
					id: 'level',
					min: 0,
					max: 99,
					default: 50,
				},
			],
			callback: async (event) => {
				const ch = parseInt(event.options.channel) & 0x0f
				const level = parseInt(event.options.level) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x61' +
						String.fromCharCode(ch) +
						'\x00\x00' +
						String.fromCharCode((level >> 4) & 0x0f) +
						String.fromCharCode(level & 0x0f) +
						'\xFF',
				)
			},
		},
		audioInputLevelAdjust: {
			models: CAP_FR7_AM7,
			name: 'Audio Input Level Adjust (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: '2', label: 'Up' },
						{ id: '3', label: 'Down' },
					],
					default: '2',
				},
				{
					type: 'dropdown',
					label: 'Channel',
					id: 'channel',
					choices: [
						{ id: '0', label: 'Master' },
						{ id: '1', label: 'CH1' },
						{ id: '2', label: 'CH2' },
					],
					default: '0',
				},
				{
					type: 'number',
					label: 'Step (1-10)',
					id: 'step',
					min: 1,
					max: 10,
					default: 1,
				},
			],
			callback: async (event) => {
				const dir = parseInt(event.options.dir) & 0x0f
				const ch = parseInt(event.options.channel) & 0x0f
				const step = parseInt(event.options.step) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x62' +
						String.fromCharCode(dir) +
						String.fromCharCode(ch) +
						String.fromCharCode((step >> 4) & 0x0f) +
						String.fromCharCode(step & 0x0f) +
						'\xFF',
				)
			},
		},
		displayButton: {
			models: CAP_FR7_AM7,
			name: 'Display Button (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Action',
					id: 'val',
					choices: [
						{ id: '1', label: 'Press' },
						{ id: '0', label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(camId + '\x01\x7E\x04\x75' + String.fromCharCode(parseInt(event.options.val) & 0x0f) + '\xFF')
			},
		},
		assignableButton: {
			models: CAP_FR7_AM7,
			name: 'Assignable Button (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Button',
					id: 'button',
					choices: [
						{ id: '01', label: 'Assignable 1' },
						{ id: '02', label: 'Assignable 2' },
						{ id: '03', label: 'Assignable 3' },
						{ id: '04', label: 'Assignable 4' },
						{ id: '05', label: 'Assignable 5' },
						{ id: '06', label: 'Assignable 6' },
						{ id: '07', label: 'Assignable 7' },
						{ id: '08', label: 'Assignable 8' },
						{ id: '09', label: 'Assignable 9' },
						{ id: '7F', label: 'Focus Hold' },
					],
					default: '01',
				},
				{
					type: 'dropdown',
					label: 'Action',
					id: 'action',
					choices: [
						{ id: '1', label: 'Press' },
						{ id: '0', label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x73' +
						String.fromCharCode(parseInt(event.options.button, 16) & 0xff) +
						String.fromCharCode(parseInt(event.options.action) & 0x0f) +
						'\xFF',
				)
			},
		},
		directMenu: {
			models: CAP_FR7_AM7,
			name: 'Direct Menu (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Menu Item',
					id: 'item',
					choices: [
						{ id: '00', label: 'ND Filter' },
						{ id: '01', label: 'Iris' },
						{ id: '02', label: 'ISO/Gain' },
						{ id: '03', label: 'Shutter' },
						{ id: '04', label: 'AE Level/Mode' },
						{ id: '7F', label: 'Exit' },
					],
					default: '00',
				},
				{
					type: 'dropdown',
					label: 'Action',
					id: 'action',
					choices: [
						{ id: '1', label: 'Press' },
						{ id: '0', label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x72' +
						String.fromCharCode(parseInt(event.options.item, 16) & 0xff) +
						String.fromCharCode(parseInt(event.options.action) & 0x0f) +
						'\xFF',
				)
			},
		},
		multiSelector: {
			models: CAP_FR7_AM7,
			name: 'Multi Selector (FR7/AM7)',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: '31', label: 'Up' },
						{ id: '32', label: 'Down' },
						{ id: '13', label: 'Left' },
						{ id: '23', label: 'Right' },
						{ id: '11', label: 'Up-Left' },
						{ id: '21', label: 'Up-Right' },
						{ id: '12', label: 'Down-Left' },
						{ id: '22', label: 'Down-Right' },
						{ id: '70', label: 'Set (Enter)' },
						{ id: '71', label: 'Cancel / Back' },
					],
					default: '70',
				},
				{
					type: 'dropdown',
					label: 'Action',
					id: 'action',
					choices: [
						{ id: '1', label: 'Press' },
						{ id: '0', label: 'Release' },
					],
					default: '1',
				},
			],
			callback: async (event) => {
				const dir = parseInt(event.options.dir, 16) & 0xff
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x40' +
						String.fromCharCode((dir >> 4) & 0x0f) +
						String.fromCharCode(dir & 0x0f) +
						String.fromCharCode(parseInt(event.options.action) & 0x0f) +
						'\xFF',
				)
			},
		},
		multiFunctionDialSet: {
			models: CAP_FR7_AM7,
			name: 'Multi Function Dial - Set (FR7/AM7)',
			options: [
				{
					type: 'dropdown',
					label: 'Action',
					id: 'action',
					choices: [
						{ id: '01', label: 'Press' },
						{ id: '00', label: 'Release' },
					],
					default: '01',
				},
			],
			callback: async (event) => {
				const val = parseInt(event.options.action, 16) & 0x0f
				self.VISCA.send(camId + '\x01\x7E\x04\x74\x01' + String.fromCharCode(0) + String.fromCharCode(val) + '\xFF')
			},
		},
		multiFunctionDialRotate: {
			models: CAP_FR7_AM7,
			name: 'Multi Function Dial - Rotate (FR7/AM7)',
			options: [
				{
					type: 'dropdown',
					label: 'Direction',
					id: 'dir',
					choices: [
						{ id: '2', label: 'CW (Clockwise)' },
						{ id: '3', label: 'CCW (Counter-clockwise)' },
					],
					default: '2',
				},
				{
					type: 'number',
					label: 'Steps (1-255)',
					id: 'steps',
					min: 1,
					max: 255,
					default: 1,
				},
			],
			callback: async (event) => {
				const dir = parseInt(event.options.dir) & 0x0f
				const steps = Math.min(Math.max(parseInt(event.options.steps), 1), 255)
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x41' +
						String.fromCharCode(dir) +
						String.fromCharCode((steps >> 4) & 0x0f) +
						String.fromCharCode(steps & 0x0f) +
						'\xFF',
				)
			},
		},
		presetSeparateDuration: {
			models: CAP_FR7_AM7,
			name: 'Preset Separate Duration (FR7)',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Number',
					id: 'preset',
					choices: CHOICES.PRESET,
					default: 1,
				},
				{
					type: 'number',
					label: 'Duration in seconds (1-99)',
					id: 'duration',
					min: 1,
					max: 99,
					default: 5,
				},
			],
			callback: async (event) => {
				const preset = event.options.preset === 'ps' ? self.state.presetSelector - 1 : event.options.preset - 1
				// Duration: 0x00A = 1 sec, 0x3DE = 99 sec, in 0.1 sec increments
				const dur = Math.round(parseFloat(event.options.duration) * 10) & 0xfff
				self.VISCA.send(
					camId +
						'\x01\x7E\x04\x67' +
						String.fromCharCode(preset & 0xff) +
						String.fromCharCode((dur >> 8) & 0x0f) +
						String.fromCharCode((dur >> 4) & 0x0f) +
						String.fromCharCode(dur & 0x0f) +
						'\xFF',
				)
			},
		},
		presetSeparateMode: {
			models: CAP_FR7_AM7,
			name: 'Preset Separate Mode (Speed/Duration)',
			options: [
				{
					type: 'dropdown',
					label: 'Preset Number',
					id: 'preset',
					choices: CHOICES.PRESET,
					default: 1,
				},
				{
					type: 'dropdown',
					label: 'Mode',
					id: 'mode',
					choices: [
						{ id: '0', label: 'Speed' },
						{ id: '1', label: 'Duration' },
					],
					default: '0',
				},
			],
			callback: async (event) => {
				const preset = event.options.preset === 'ps' ? self.state.presetSelector - 1 : event.options.preset - 1
				const mode = parseInt(event.options.mode) & 0x0f
				self.VISCA.send(
					camId + '\x01\x7E\x04\x27' + String.fromCharCode(preset & 0xff) + String.fromCharCode(mode) + '\xFF',
				)
			},
		},
		customCommand: {
			name: 'Custom Command',
			description: 'Request additional actions at https://github.com/bitfocus/companion-module-sony-visca/issues/35',
			options: [
				{
					type: 'textinput',
					label: 'Command example: 81 01 06 06 10 FF',
					id: 'cmd',
					regex:
						'/^(\\$\\([a-zA-Z0-9_]+:[a-zA-Z0-9_]+\\)|((8[0-7]|\\$\\([a-zA-Z0-9_]+:[a-zA-Z0-9_]+\\)) ?((([0-9a-fA-F]{2})|\\$\\([a-zA-Z0-9_]+:[a-zA-Z0-9_]+\\)) ?){1,13}))$/',
					useVariables: true,
				},
			],
			callback: async (event) => {
				const hexData = event.options.cmd.replace(/\s+/g, '')
				const tempBuffer = Buffer.from(hexData, 'hex')
				self.log('info', 'Custom Command: ' + self.VISCA.msgToString(tempBuffer, false))
				self.log(
					'info',
					'Please consider requesting this command to be added to the module at https://github.com/bitfocus/companion-module-sony-visca/issues/35',
				)
				self.VISCA.send(tempBuffer)
			},
		},
	}
}

function getSpeedCodes(self) {
	// const CHOICES = self.choices
	const speed = self.speed
	self.updateVariables()
	return {
		pan: String.fromCharCode(speed.pan),
		tilt: String.fromCharCode(speed.tilt),
		zoom: String.fromCharCode(speed.zoom),
		focus: String.fromCharCode(speed.focus),
	}
}

function formatActionsMarkdown(title, actions) {
	let markdown = `\n### ${title} Actions\n\n`
	for (const action in actions) {
		if (actions[action].hideFromHelp) continue
		markdown += `- ${actions[action].name}\n`
	}
	return markdown
}

export function getActionsMarkdown() {
	let markdown = '## Actions Implemented\n'

	// dummy values for getActionDefinitions(self) when generating HELP.md
	const self = {
		config: { id: '128' },
		speed: { pan: 0x0c, tilt: 0x0c, zoom: 4, focus: 3 },
		state: { viscaId: 128 },
		choices: {
			SPEED: [{ id: 0, label: 0 }],
			IRIS: [{ id: '00', label: 'Auto' }],
			GAIN: [{ id: '00', label: 'Auto' }],
			SHUTTER: [{ id: '00', label: 'Auto' }],
			PRESET: [{ id: '00', label: 'Preset 1' }],
		},
		updateVariables: () => {},
	}

	markdown += formatActionsMarkdown('Pan/Tilt', getPanTiltActionDefinitions(self))
	markdown += formatActionsMarkdown('Lens', getLensActionDefinitions(self))
	markdown += formatActionsMarkdown('Exposure', getExposureActionDefinitions(self))
	markdown += formatActionsMarkdown('Color', getColorActionDefinitions(self))
	markdown += formatActionsMarkdown('Camera Preset', getPresetActionDefinitions(self))
	markdown += formatActionsMarkdown('Miscellaneous', getMiscActionDefinitions(self))
	markdown = markdown.replace(
		'Custom Command',
		'Custom Command - _If you use a custom command that may be a useful action for others please let us know at [Issues - Custom Commands #35](https://github.com/bitfocus/companion-module-sony-visca/issues/35)_',
	)
	return markdown
}

function getIdOfDefault(props) {
	const d = props.find((el) => Object.prototype.hasOwnProperty.call(el, 'default') && el.default)
	if (d === undefined) {
		return props[0].id
	}
	return d.id
}

function isFr7Model(self) {
	const model = self?.config?.model
	return model === '051E' || model === '051Ek' || model === '051F'
}

// Pan/tilt position encoding format per model:
// 5+5 nibble (20-bit pan + 20-bit tilt): FR7, 360SHE/280SHE
const PT_5_5_MODELS = new Set(['051E', '051Ek', '051F', '0604', '0605'])
// 5+4 nibble (20-bit pan + 16-bit tilt): X1000, H780, H800
const PT_5_4_MODELS = new Set(['0519', '051A', '051B'])

function writeNibbles(cmd, offset, value, count) {
	const shift = (count - 1) * 4
	for (let i = 0; i < count; i++) {
		cmd.writeUInt8((value >> (shift - i * 4)) & 0x0f, offset + i)
	}
}

// Zoom (04 47) / Focus (04 48) Direct: 8x 01 04 cc 0p 0q 0r 0s FF
function buildLensDirectCmd(camId, cmdByte, position) {
	const pos = Math.max(0, Math.min(0xffff, Number.isFinite(position) ? position : 0))
	const cmd = Buffer.from(camId + '\x01\x04\x00\x00\x00\x00\x00\xFF', 'binary')
	cmd.writeUInt8(cmdByte, 3)
	writeNibbles(cmd, 4, pos, 4)
	return cmd
}

function buildPtPositionCmd(self, cmdByte, speed, pan, tilt) {
	const camId = parseInt(self.state.viscaId)
	const model = self?.config?.model
	let panNibbles = 4
	let tiltNibbles = 4
	if (PT_5_5_MODELS.has(model)) {
		panNibbles = 5
		tiltNibbles = 5
	} else if (PT_5_4_MODELS.has(model)) {
		panNibbles = 5
		tiltNibbles = 4
	}
	const len = 6 + panNibbles + tiltNibbles + 1 // header(6) + pan + tilt + FF
	const cmd = Buffer.alloc(len)
	cmd.writeUInt8(camId, 0)
	cmd.writeUInt8(0x01, 1)
	cmd.writeUInt8(0x06, 2)
	cmd.writeUInt8(cmdByte, 3)
	cmd.writeUInt8(speed, 4)
	cmd.writeUInt8(0x00, 5)
	const panMask = (1 << (panNibbles * 4)) - 1
	const tiltMask = (1 << (tiltNibbles * 4)) - 1
	writeNibbles(cmd, 6, pan & panMask, panNibbles)
	writeNibbles(cmd, 6 + panNibbles, tilt & tiltMask, tiltNibbles)
	cmd.writeUInt8(0xff, len - 1)
	return cmd
}

async function sendFr7GainAdjust(self, camId, direction, step) {
	const directMenuPress = Buffer.from(camId + '\x01\x7E\x04\x72\x02\x01\xFF', 'binary')
	const directMenuRelease = Buffer.from(camId + '\x01\x7E\x04\x72\x02\x00\xFF', 'binary')
	let cmd = Buffer.from(camId + '\x01\x7E\x04\x41\x00\x00\x00\xFF', 'binary')
	cmd.writeUInt8(direction === 1 ? 0x02 : 0x03, 5)
	cmd.writeUInt8((step & 0xf0) >> 4, 6)
	cmd.writeUInt8(step & 0x0f, 7)

	// Open ISO/Gain direct menu, move the dial, then toggle the same menu target off again.
	self.VISCA.send(directMenuPress)
	await delayMs(50)
	self.VISCA.send(directMenuRelease)
	await delayMs(50)
	self.VISCA.send(cmd)
	await delayMs(50)
	self.VISCA.send(directMenuPress)
	await delayMs(50)
	self.VISCA.send(directMenuRelease)
}

function delayMs(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms))
}

function getHexStep(stepInput, fallback = 1) {
	const step = parseInt(stepInput, 16)
	if (Number.isNaN(step) || step < 1) {
		return fallback
	}
	return Math.min(step, 0xff)
}
