import { COLORS, readableTextColor, toColorNumber } from './colors.js'
import {
	image_up,
	image_down,
	image_left,
	image_right,
	image_up_left,
	image_up_right,
	image_down_left,
	image_down_right,
	image_rotary_bg,
} from './images.js'

export function getPresetDefinitions(self, availableActionIds, availableFeedbackIds) {
	const all = {
		...panTiltPresets,
		...lensPresets,
		...exposurePresets,
		...colorPresets,
		...systemPresets,
		...getCameraPresets(self),
		...rotationEnabledPresets,
	}

	// Determine which presets survive filtering
	const filtered = {}
	for (const [key, preset] of Object.entries(all)) {
		if (
			!availableActionIds ||
			(presetActionsAvailable(preset, availableActionIds) && presetFeedbacksAvailable(preset, availableFeedbackIds))
		) {
			filtered[key] = preset
		}
	}

	// Build presets object (without category) and collect IDs per category
	const presets = {}
	const categoryMap = {}
	for (const [key, preset] of Object.entries(filtered)) {
		const category = preset.category || 'Uncategorized'
		const { category: _category, ...rest } = preset
		presets[key] = rest
		if (!categoryMap[category]) categoryMap[category] = []
		categoryMap[category].push(key)
	}

	// Build structure from categories in stable order
	const categoryOrder = ['Pan/Tilt', 'Lens', 'Exposure', 'Color', 'System', 'Presets', 'Rotation Enabled']
	const structure = []
	for (const name of categoryOrder) {
		const ids = categoryMap[name]
		if (ids && ids.length > 0) {
			structure.push({
				id: name.toLowerCase().replace(/[/ ]+/g, '-'),
				name,
				definitions: ids,
			})
		}
	}

	return { structure, presets }
}

function presetFeedbacksAvailable(preset, availableFeedbackIds) {
	if (!availableFeedbackIds || !preset.feedbacks) return true
	for (const feedback of preset.feedbacks) {
		if (feedback.feedbackId && !availableFeedbackIds.has(feedback.feedbackId)) return false
	}
	return true
}

function presetActionsAvailable(preset, availableActionIds) {
	if (!preset.steps) return true
	for (const step of preset.steps) {
		for (const [key, value] of Object.entries(step)) {
			if (key === 'down' || key === 'up') {
				if (Array.isArray(value)) {
					for (const action of value) {
						if (action.actionId && !availableActionIds.has(action.actionId)) return false
					}
				}
			} else if (typeof key === 'string' && /^\d+$/.test(key)) {
				// Duration group — can be array or { options, actions }
				const actions = Array.isArray(value) ? value : value?.actions
				if (Array.isArray(actions)) {
					for (const action of actions) {
						if (action.actionId && !availableActionIds.has(action.actionId)) return false
					}
				}
			}
		}
	}
	return true
}

const panTiltPresets = {
	'panTilt-up': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Up',
		style: {
			text: '',
			png64: image_up,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'up',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-down': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Down',
		style: {
			text: '',
			png64: image_down,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'down',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-left': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Left',
		style: {
			text: '',
			png64: image_left,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'left',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-right': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Right',
		style: {
			text: '',
			png64: image_right,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'right',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-upLeft': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Up Left',
		style: {
			text: '',
			png64: image_up_left,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'upLeft',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-upRight': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Up Right',
		style: {
			text: '',
			png64: image_up_right,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'upRight',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-downLeft': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Down Left',
		style: {
			text: '',
			png64: image_down_left,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'downLeft',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-downright': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Down Right',
		style: {
			text: '',
			png64: image_down_right,
			pngalignment: 'center:center',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLUE,
		},
		steps: [
			{
				down: [
					{
						actionId: 'downRight',
						options: {},
					},
				],
				up: [
					{
						actionId: 'stop',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-home': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Home',
		style: {
			text: 'HOME',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'home',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-speedUp': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan/Tilt Speed Up',
		style: {
			text: 'Pan/Tilt\\nFaster\\n$(sony-visca:panSpeed)/$(sony-visca:tiltSpeed)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'panTiltSpeedAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-speedDown': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan/Tilt Speed Down',
		style: {
			text: 'Pan/Tilt\\nSlower\\n$(sony-visca:panSpeed)/$(sony-visca:tiltSpeed)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'panTiltSpeedAdjust',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-speedDefault': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan/Tilt Speed Default',
		style: {
			text: 'Pan/Tilt\\nSpeed\\nDefault',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'panTiltSpeedAdjust',
						options: { val: '3' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-slowMode': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan/Tilt Slow Mode (normal/slow)',
		style: {
			text: 'ptSlow\\nMode\\n$(sony-visca:ptSlowMode)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'ptSlow',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'ptSlowModeOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'panTilt-rampCurve': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Ramp Curve',
		style: {
			text: 'Ramp\\nCurve\\n$(sony-visca:rampCurve)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'rampCurve',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-center': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Go To Center (0°/0°)',
		style: {
			text: 'Center\\n0°/0°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptAbsolute', options: { units: 'deg', speed: 12, pan: 0, tilt: 0 } }] }],
		feedbacks: [
			{
				feedbackId: 'ptAtPosition',
				options: { pan: 0, tilt: 0, tolerance: 1 },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'panTilt-left90': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan Left 90°',
		style: {
			text: 'Pan\\nLeft 90°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptAbsolute', options: { units: 'deg', speed: 12, pan: -90, tilt: 0 } }] }],
		feedbacks: [
			{
				feedbackId: 'ptAtPosition',
				options: { pan: -90, tilt: 0, tolerance: 1 },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'panTilt-right90': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan Right 90°',
		style: {
			text: 'Pan\\nRight 90°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptAbsolute', options: { units: 'deg', speed: 12, pan: 90, tilt: 0 } }] }],
		feedbacks: [
			{
				feedbackId: 'ptAtPosition',
				options: { pan: 90, tilt: 0, tolerance: 1 },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'panTilt-tiltUp45': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Tilt Up 45°',
		style: {
			text: 'Tilt\\nUp 45°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptAbsolute', options: { units: 'deg', speed: 12, pan: 0, tilt: 45 } }] }],
		feedbacks: [
			{
				feedbackId: 'ptAtPosition',
				options: { pan: 0, tilt: 45, tolerance: 1 },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'panTilt-relPanRight10': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan +10°',
		style: {
			text: 'Pan\\n+10°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptRelative', options: { speed: 12, pan: 10, tilt: 0 } }] }],
		feedbacks: [],
	},
	'panTilt-relPanLeft10': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan -10°',
		style: {
			text: 'Pan\\n-10°',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'ptRelative', options: { speed: 12, pan: -10, tilt: 0 } }] }],
		feedbacks: [],
	},
	'panTilt-ptzfDirect': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Pan/Tilt/Zoom/Focus Direct - edit the action to set positions',
		keywords: ['ptzf', 'absolute', 'position', 'zoom', 'focus', 'direct'],
		style: {
			text: 'PTZF\\nDirect',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'ptzfDirect',
						options: {
							usePan: true,
							useTilt: true,
							useZoom: true,
							useFocus: false,
							units: 'deg',
							speed: 12,
							pan: 0,
							tilt: 0,
							zoom: 0,
							focusMode: 'manual',
							focus: 32768,
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'panTilt-autoFraming': {
		type: 'simple',
		category: 'Pan/Tilt',
		name: 'Auto Framing Toggle',
		style: {
			text: 'Auto\\nFraming\\n$(sony-visca:ptzAutoFraming)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [{ actionId: 'ptzAutoFraming', options: { val: '2' } }],
			},
		],
		feedbacks: [
			{
				feedbackId: 'ptzAutoFramingOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
}

const lensPresets = {
	'lens-zoomIn': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom In (variable speed)',
		style: {
			text: 'ZOOM\\n$(sony-visca:zoomRatio)\\nIN\\n$(sony-visca:zoomPositionBar)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomInVS',
						options: {
							val: 'v',
						},
					},
				],
				up: [
					{
						actionId: 'zoomS',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomOut': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom Out (variable speed)',
		style: {
			text: 'ZOOM\\n$(sony-visca:zoomRatio)\\nOUT\\n$(sony-visca:zoomPositionBar)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomOutVS',
						options: {
							val: 'v',
						},
					},
				],
				up: [
					{
						actionId: 'zoomS',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomModeToggle': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom Mode Toggle',
		style: {
			text: 'Zoom\\nMode\\n$(sony-visca:zoomMode)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomModeToggle',
						options: { modeA: '4', modeB: '3', modeC: 'none' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'zoomMode',
				options: { mode: 'Clr Img' },
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'lens-focusFar': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Far (variable speed)',
		style: {
			text: 'FOCUS\\nFAR\\n$(sony-visca:focusPositionBar)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusFarVS',
						options: {
							val: 'v',
						},
					},
				],
				up: [
					{
						actionId: 'focusS',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusNear': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Near (variable speed)',
		style: {
			text: 'FOCUS\\nNEAR\\n$(sony-visca:focusPositionBar)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusNearVS',
						options: {
							val: 'v',
						},
					},
				],
				up: [
					{
						actionId: 'focusS',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusAuto': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Mode - Auto/Manual',
		style: {
			text: '$(sony-visca:focusMode)\\nFocus',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.DARK_RED,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusM',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'manualFocus',
				options: {},
				style: {
					bgcolor: COLORS.BLACK,
				},
			},
		],
	},
	'lens-opaf': {
		type: 'simple',
		category: 'Lens',
		name: 'One Push Auto Focus',
		style: {
			text: 'O.P.\\nAF',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusOpaf',
						options: {},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-pushAfMf': {
		type: 'simple',
		category: 'Lens',
		name: 'Push AF/MF (FR7)',
		style: {
			text: 'Push\\nAF/MF',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'pushAfMf',
						options: { val: '1' },
					},
				],
				up: [
					{
						actionId: 'pushAfMf',
						options: { val: '0' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomSpeedUp': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom Speed Faster',
		style: {
			text: 'Zoom\\n$(sony-visca:zoomSpeed)\\nFaster',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomSpeedAdjust',
						options: { val: 'u' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomSpeedDown': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom Speed Slower',
		style: {
			text: 'Zoom\\n$(sony-visca:zoomSpeed)\\nSlower',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomSpeedAdjust',
						options: { val: 'd' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomSpeedDefault': {
		type: 'simple',
		category: 'Lens',
		name: 'Zoom Speed Default (1)',
		style: {
			text: 'Zoom\\nSpeed\\nDefault',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomSpeedAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusSpeedUp': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Speed Faster',
		style: {
			text: 'Focus\\n$(sony-visca:focusSpeed)\\nFaster',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusSpeedAdjust',
						options: { val: 'u' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusSpeedDown': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Speed Slower',
		style: {
			text: 'Focus\\n$(sony-visca:focusSpeed)\\nSlower',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusSpeedAdjust',
						options: { val: 'd' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusSpeedDefault': {
		type: 'simple',
		category: 'Lens',
		name: 'Focus Speed Default (1)',
		style: {
			text: 'Focus\\nSpeed\\nDefault',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusSpeedAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
}

const exposurePresets = {
	'exposure-autoManual': {
		type: 'simple',
		category: 'Exposure',
		name: 'Exposure Mode Toggle',
		style: {
			text: '$(sony-visca:expMode)\\nExpose',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'expMToggle',
						options: {
							modeA: '0',
							modeB: '1',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'exposureMode',
				options: { mode: 'Auto' },
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'exposure-brightMode': {
		type: 'simple',
		category: 'Exposure',
		name: 'Bright Mode (toggle with Auto)',
		style: {
			text: '$(sony-visca:expMode)\\nExpose',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'expMToggle',
						options: {
							modeA: '0',
							modeB: '5',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'exposureMode',
				options: { mode: 'Bright' },
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'exposure-irisUp': {
		type: 'simple',
		category: 'Exposure',
		name: 'Iris Up',
		style: {
			text: 'IRIS\\n$(sony-visca:irisLevel)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'irisAdjust',
						options: { val: '1', step: '20' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-irisDown': {
		type: 'simple',
		category: 'Exposure',
		name: 'Iris Down',
		style: {
			text: 'IRIS\\n$(sony-visca:irisLevel)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'irisAdjust',
						options: { val: '2', step: '20' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-gainUp': {
		type: 'simple',
		category: 'Exposure',
		name: 'Gain Up',
		style: {
			text: 'Gain\\n$(sony-visca:gainLevel)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'gainAdjust',
						options: { val: '1', step: '01' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-gainDown': {
		type: 'simple',
		category: 'Exposure',
		name: 'Gain Down',
		style: {
			text: 'Gain\\n$(sony-visca:gainLevel)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'gainAdjust',
						options: { val: '2', step: '01' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-shutterUp': {
		type: 'simple',
		category: 'Exposure',
		name: 'Shutter Up',
		style: {
			text: 'Shutter\\n$(sony-visca:shutterSpeed)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'shutterAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-shutterDown': {
		type: 'simple',
		category: 'Exposure',
		name: 'Shutter Down',
		style: {
			text: 'Shutter\\n$(sony-visca:shutterSpeed)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'shutterAdjust',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-brightnessUp': {
		type: 'simple',
		category: 'Exposure',
		name: 'Brightness Up',
		style: {
			text: 'Bright\\n$(sony-visca:brightPosition)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'brightnessAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-brightnessDown': {
		type: 'simple',
		category: 'Exposure',
		name: 'Brightness Down',
		style: {
			text: 'Bright\\n$(sony-visca:brightPosition)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'brightnessAdjust',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-ExposureCompOnOff': {
		type: 'simple',
		category: 'Exposure',
		name: 'Exposure Compensation On/Off',
		style: {
			text: 'Exp\\nComp\\n$(sony-visca:expCompOnOff)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'exposureCompOnOff',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'exposureCompOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'exposure-CompensationUp': {
		type: 'simple',
		category: 'Exposure',
		name: 'Exposure Compensation Up',
		style: {
			text: 'Exp\\nComp\\n$(sony-visca:expCompLevel)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'exposureComp',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-CompensationDown': {
		type: 'simple',
		category: 'Exposure',
		name: 'Exposure Compensation Down',
		style: {
			text: 'Exp\\nComp\\n$(sony-visca:expCompLevel)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'exposureComp',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-CompensationReset': {
		type: 'simple',
		category: 'Exposure',
		name: 'Exposure Compensation Reset',
		style: {
			text: 'Exp\\nComp\\nReset',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'exposureComp',
						options: { val: '3' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-BacklightCompOnOff': {
		type: 'simple',
		category: 'Exposure',
		name: 'Backlight Compensation On/Off',
		style: {
			text: 'BckLite\\nComp\\n$(sony-visca:backlightComp)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'backlightComp',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'backlightCompOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'exposure-SpotlightCompOnOff': {
		type: 'simple',
		category: 'Exposure',
		name: 'Spotlight Compensation On/Off',
		style: {
			text: 'SptLite\\nComp\\n$(sony-visca:spotlightComp)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'spotlightComp',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'spotlightCompOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'exposure-LowLightBasisBrightness': {
		type: 'simple',
		category: 'Exposure',
		name: 'Low Light Basis Brightness On/Off',
		style: {
			text: 'LowLight\\nBasis\\n$(sony-visca:lowLightBasisBrightness)',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'lowLightBasisBrightness',
						options: { bol: '2' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'lowLightBasisBrightnessOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
}

const colorPresets = {
	'color-wbModeAuto': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Auto1',
		style: {
			text: 'WB\\nAuto1',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '0',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Auto 1' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeAuto2': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Auto2 (ATW)',
		style: {
			text: 'WB\\nAuto2',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '4',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Auto 2' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeIndoor': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Indoor',
		style: {
			text: 'WB\\nIndoor',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Indoor' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeOutdoor': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Outdoor',
		style: {
			text: 'WB\\nOutdoor',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '2',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Outdoor' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeManual': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Manual',
		style: {
			text: 'WB\\nManual',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '5',
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Manual' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeCustom': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - Custom',
		style: {
			text: 'WB\\nCustom',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbCustom',
						options: {
							rSet: true,
							bSet: true,
							rVal: '192',
							bVal: '192',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbModeOPWB': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance Mode - One push WB',
		style: {
			text: 'WB\\n1 Push',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbModeStandard',
						options: {
							val: '3',
						},
					},
				],
				up: [],
				1000: {
					options: {
						runWhileHeld: true,
					},
					actions: [
						{
							actionId: 'wbTrigger',
							options: {},
						},
					],
				},
			},
		],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'One Push' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeATW-FR7': {
		type: 'simple',
		category: 'Color',
		name: 'WB Mode - ATW (FR7)',
		style: {
			text: 'WB\\nATW',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'wbModeFr7', options: { val: '4' } }] }],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'ATW' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModeMemA-FR7': {
		type: 'simple',
		category: 'Color',
		name: 'WB Mode - Memory A (FR7)',
		style: {
			text: 'WB\\nMem A',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'wbModeFr7', options: { val: '5' } }] }],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Memory A' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbModePreset-FR7': {
		type: 'simple',
		category: 'Color',
		name: 'WB Mode - Preset (FR7)',
		style: {
			text: 'WB\\nPreset',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'wbModeFr7', options: { val: 'A' } }] }],
		feedbacks: [
			{
				feedbackId: 'whiteBalanceMode',
				options: { mode: 'Preset' },
				style: { color: COLORS.WHITE, bgcolor: COLORS.DARK_ORANGE },
			},
		],
	},
	'color-wbRedGainUp': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Red Gain Up (must be in WB Manual)',
		style: {
			text: 'R Gain\\n$(sony-visca:redGain)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: '#660000',
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'r',
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbRedGainDown': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Red Gain Down (must be in WB Manual)',
		style: {
			text: 'R Gain\\n$(sony-visca:redGain)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: '#660000',
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'r',
							val: '2',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbBlueGainUp': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Blue Gain Up (must be in WB Manual)',
		style: {
			text: 'B Gain\\n$(sony-visca:blueGain)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: '#000066',
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'b',
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbBlueGainDown': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Blue Gain Down (must be in WB Manual)',
		style: {
			text: 'B Gain\\n$(sony-visca:blueGain)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: '#000066',
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'b',
							val: '2',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbOffsetUp': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Offset Up (more red)',
		style: {
			text: 'WB\\nOffset\\n$(sony-visca:wbOffset)\\nUp',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbOffsetDown': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Offset Down (more blue)',
		style: {
			text: 'WB\\nOffset\\n$(sony-visca:wbOffset)\\nDown',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbOffsetReset': {
		type: 'simple',
		category: 'Color',
		name: 'White Balance - Offset Reset',
		style: {
			text: 'WB\\nOffset\\nReset',
			size: '14',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '3' },
					},
				],
			},
		],
		feedbacks: [],
	},
}

const systemPresets = {
	'system-powerOn': {
		type: 'simple',
		category: 'System',
		name: 'Camera Power On',
		style: {
			text: 'Cam\nOn',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'cameraPower',
						options: { val: '02' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'system-powerOff': {
		type: 'simple',
		category: 'System',
		name: 'Camera Power Off',
		style: {
			text: 'Cam\nOff',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'cameraPower',
						options: { val: '03' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'system-menuBack': {
		type: 'simple',
		category: 'System',
		name: 'Menu/Back Button',
		style: {
			text: 'Menu\n/Back',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'menu',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'system-menuEnter': {
		type: 'simple',
		category: 'System',
		name: 'Menu Enter Button',
		style: {
			text: 'Menu\nEnter',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [
			{
				down: [
					{
						actionId: 'menu',
						options: { val: '2' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'system-startStopRecording': {
		type: 'simple',
		category: 'System',
		name: 'Recording Button (press/release)',
		style: {
			text: 'Start\nStop\nRec',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'internalRecording',
						options: { bol: 1 },
					},
				],
				up: [
					{
						actionId: 'internalRecording',
						options: { bol: 0 },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'recordingActive',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_RED,
				},
			},
			{
				feedbackId: 'recordingPulse',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.RED,
				},
			},
		],
	},
	'system-tallyRed': {
		type: 'simple',
		category: 'System',
		name: 'Tally Red Toggle',
		style: {
			text: 'Tally\\nRed\\n$(sony-visca:tallyRed)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'tally', options: { mode: 'toggle', color: 'red' } }] }],
		feedbacks: [
			{
				feedbackId: 'tallyRedOn',
				options: {},
				style: { color: COLORS.WHITE, bgcolor: COLORS.RED },
			},
		],
	},
	'system-tallyGreen': {
		type: 'simple',
		category: 'System',
		name: 'Tally Green Toggle (FR7)',
		style: {
			text: 'Tally\\nGreen\\n$(sony-visca:tallyGreen)',
			size: '18',
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		steps: [{ down: [{ actionId: 'tally', options: { mode: 'toggle', color: 'green' } }] }],
		feedbacks: [
			{
				feedbackId: 'tallyGreenOn',
				options: {},
				style: { color: COLORS.WHITE, bgcolor: 0x00aa00 },
			},
		],
	},
}

function getCameraPresets(self) {
	const bgColor = toColorNumber(self?.config?.presetColorBG, COLORS.CHARCOAL)
	const textColor = readableTextColor(toColorNumber(self?.config?.presetColorText, COLORS.WHITE), bgColor)
	const selectedBG = toColorNumber(self?.config?.presetSelectedBG, 0x777788)
	const selectedText = readableTextColor(toColorNumber(self?.config?.presetSelectedText, COLORS.BLACK), selectedBG)
	// Camera preset buttons keep their preset number in a local variable, so the button text,
	// actions and feedbacks all follow it. Change $(local:presetNumber) once to retarget the button.
	const presetNumber = { isExpression: true, value: '$(local:presetNumber)' }
	const presetLocalVariable = (n) => [
		{
			variableName: 'presetNumber',
			variableType: 'simple',
			startupValue: n,
			headline: 'Camera preset number (1-64)',
		},
	]
	const presets = {}
	for (let i = 0; i < 64; i++) {
		presets['presets-Preset' + i] = {
			type: 'simple',
			category: 'Presets',
			name: 'Preset ' + (i + 1),
			style: {
				text: 'Preset\\n$(local:presetNumber)',
				size: '18',
				color: textColor,
				bgcolor: bgColor,
			},
			localVariables: presetLocalVariable(i + 1),
			steps: [
				{
					down: [],
					up: [
						{
							actionId: 'recallPset',
							options: {
								val: presetNumber,
							},
							delay: 0,
						},
					],
					2000: {
						options: {
							runWhileHeld: true,
						},
						actions: [
							{
								actionId: 'savePset',
								options: {
									val: presetNumber,
								},
								delay: 0,
							},
							{
								actionId: 'buttonFeedback',
								options: { bol: '1' },
								delay: 0,
							},
						],
					},
					2001: [
						{
							actionId: 'buttonFeedback',
							options: { bol: '0' },
						},
					],
				},
			],
			feedbacks: [
				{
					feedbackId: 'lastPresetUsed',
					options: { preset: presetNumber },
					style: {
						color: COLORS.WHITE,
						bgcolor: COLORS.DARK_ORANGE,
					},
				},
				{
					feedbackId: 'selectedPreset',
					options: { preset: presetNumber },
					style: {
						color: selectedText,
						bgcolor: selectedBG,
					},
				},
				{
					feedbackId: 'heldFeedback',
					options: {},
					style: {
						color: COLORS.BLACK,
						bgcolor: COLORS.YELLOW,
					},
				},
			],
		}
	}
	for (let i = 1; i < 65; i++) {
		presets['presets-PresetSelector' + i] = {
			type: 'simple',
			category: 'Presets',
			name: 'Set presetSelector variable',
			style: {
				text: 'Select\\nPreset\\n$(local:presetNumber)',
				size: '18',
				color: textColor,
				bgcolor: bgColor,
				show_topbar: false,
			},
			localVariables: presetLocalVariable(i),
			steps: [
				{
					down: [
						{
							actionId: 'setPresetSelector',
							options: { val: presetNumber },
						},
					],
				},
			],
			feedbacks: [
				{
					feedbackId: 'selectedPreset',
					options: { preset: presetNumber },
					style: {
						color: selectedText,
						bgcolor: selectedBG,
					},
				},
			],
		}
	}
	presets['presets-PresetPS'] = {
		type: 'simple',
		category: 'Presets',
		name: 'Selected Preset - tap to recall, hold to save the preset chosen with Select Preset',
		style: {
			text: '$(sony-visca:presetSelector)\\nSelected\\nPreset',
			size: '16',
			color: textColor,
			bgcolor: bgColor,
			show_topbar: false,
		},
		steps: [
			{
				down: [],
				up: [
					{
						actionId: 'recallPset',
						options: {
							val: 'ps',
						},
						delay: 0,
					},
				],
				2000: {
					options: {
						runWhileHeld: true,
					},
					actions: [
						{
							actionId: 'savePset',
							options: {
								val: 'ps',
							},
							delay: 0,
						},
						{
							actionId: 'buttonFeedback',
							options: { bol: '1' },
							delay: 0,
						},
					],
				},
				2001: [
					{
						actionId: 'buttonFeedback',
						options: { bol: '0' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'heldFeedback',
				options: {},
				style: {
					color: COLORS.BLACK,
					bgcolor: COLORS.YELLOW,
				},
			},
		],
	}
	presets['presets-PresetInc'] = {
		type: 'simple',
		category: 'Presets',
		name: 'Increment presetSelector variable',
		style: {
			text: 'Preset\\nSelect\\n+1',
			size: '18',
			color: textColor,
			bgcolor: bgColor,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'modifyPresetSelector',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	}
	presets['presets-PresetDec'] = {
		type: 'simple',
		category: 'Presets',
		name: 'Decrement presetSelector variable',
		style: {
			text: 'Preset\\nSelect\\n-1',
			size: '18',
			color: textColor,
			bgcolor: bgColor,
			show_topbar: false,
		},
		steps: [
			{
				down: [
					{
						actionId: 'modifyPresetSelector',
						options: { val: '-1' },
					},
				],
			},
		],
		feedbacks: [],
	}
	return presets
}

// Knob preset for an "Adjust (up/down/reset)" action using the 2=Up, 3=Down, 0=Reset convention
function rotaryUpDownResetPreset(actionId, name, text) {
	return {
		type: 'simple',
		category: 'Rotation Enabled',
		name,
		style: {
			text,
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [{ actionId, options: { val: '0' } }],
				rotate_left: [{ actionId, options: { val: '3' } }],
				rotate_right: [{ actionId, options: { val: '2' } }],
			},
		],
		feedbacks: [],
	}
}

// Knob preset for a pan/tilt/zoom/focus dial: press/release report to the module (fine steps
// while held, tap action on a release without turning), turning runs the given actions
function rotaryDialPreset(name, text, dial, rotateLeft, rotateRight) {
	return {
		type: 'simple',
		category: 'Rotation Enabled',
		name,
		style: {
			text,
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [{ actionId: 'dialButton', options: { dial, phase: 'down', tap: true } }],
				up: [{ actionId: 'dialButton', options: { dial, phase: 'up', tap: true } }],
				rotate_left: rotateLeft,
				rotate_right: rotateRight,
			},
		],
		feedbacks: [],
	}
}

const rotationEnabledPresets = {
	'exposure-iris': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Iris - tap to open iris',
		style: {
			text: 'Iris\\n$(sony-visca:irisLevel)\\n$(sony-visca:irisPositionBar)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'irisS',
						options: {
							val: '15',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'irisAdjust',
						options: { val: '2' },
					},
				],
				rotate_right: [
					{
						actionId: 'irisAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-gain': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Gain - tap to set to 0dB',
		style: {
			text: 'Gain\\n$(sony-visca:gainLevel)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'gainS',
						options: {
							val: '01',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'gainAdjust',
						options: { val: '2', step: '01' },
					},
				],
				rotate_right: [
					{
						actionId: 'gainAdjust',
						options: { val: '1', step: '01' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-shutter': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Shutter - tap for default (1/60 or 1/50)',
		style: {
			text: 'Shutter\\n$(sony-visca:shutterSpeed)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'shutS',
						options: {
							val: '12',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'shutterAdjust',
						options: { val: '2' },
					},
				],
				rotate_right: [
					{
						actionId: 'shutterAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-brightness': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Brightness - tap for default (1/60 or 1/50)',
		style: {
			text: 'Bright',
			size: '18',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'brightnessSet',
						options: {
							val: '11',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'brightnessAdjust',
						options: { val: '2' },
					},
				],
				rotate_right: [
					{
						actionId: 'brightnessAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'exposure-Compensation': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Exposure Compensation - tap to reset, hold to toggle',
		style: {
			text: 'Expose\\nComp\\n$(sony-visca:expCompLevel)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				up: [
					{
						actionId: 'exposureComp',
						options: { val: '3' },
					},
				],
				1000: {
					options: {
						runWhileHeld: true,
					},
					actions: [
						{
							actionId: 'exposureCompOnOff',
							options: { bol: '2' },
						},
					],
				},
				rotate_left: [
					{
						actionId: 'exposureComp',
						options: { val: '2' },
					},
				],
				rotate_right: [
					{
						actionId: 'exposureComp',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'exposureCompOn',
				options: {},
				style: {
					color: COLORS.WHITE,
					bgcolor: COLORS.DARK_ORANGE,
				},
			},
		],
	},
	'color-wbRedGain': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Red Gain - tap for default (192)',
		style: {
			text: 'R Gain\\n$(sony-visca:redGain)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: '#660000',
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbCustom',
						options: {
							rSet: true,
							bSet: false,
							rVal: 192,
							bVal: 192,
						},
					},
				],
				rotate_left: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'r',
							val: '2',
						},
					},
				],
				rotate_right: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'r',
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbBlueGain': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Blue Gain - tap for default (192)',
		style: {
			text: 'B Gain\\n$(sony-visca:blueGain)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: '#000066',
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbCustom',
						options: {
							rSet: false,
							bSet: true,
							rVal: 192,
							bVal: 192,
						},
					},
				],
				rotate_left: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'b',
							val: '2',
						},
					},
				],
				rotate_right: [
					{
						actionId: 'wbAdjust',
						options: {
							rb: 'b',
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-wbOffset': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'White Balance Offset - tap to reset',
		style: {
			text: 'WB\\nOffset\\n$(sony-visca:wbOffset)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '3' },
					},
				],
				rotate_left: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '2' },
					},
				],
				rotate_right: [
					{
						actionId: 'wbOffsetAdjust',
						options: { val: '1' },
					},
				],
			},
		],
		feedbacks: [],
	},
	'color-saturation': rotaryUpDownResetPreset(
		'colorLevelAdjust',
		'Saturation (Color Level) - tap to reset',
		'Satur-\\nation\\n$(sony-visca:colorGain)',
	),
	'picture-kneePoint': rotaryUpDownResetPreset(
		'kneePointAdjust',
		'Knee Point - tap to reset (6)',
		'Knee\\nPoint\\n$(sony-visca:kneePoint)',
	),
	'picture-kneeSlope': rotaryUpDownResetPreset(
		'kneeSlopeAdjust',
		'Knee Slope - tap to reset (0)',
		'Knee\\nSlope\\n$(sony-visca:kneeSlope)',
	),
	'picture-gammaLevel': rotaryUpDownResetPreset(
		'gammaLevelAdjust',
		'Gamma Level - tap to reset (0)',
		'Gamma\\nLevel\\n$(sony-visca:gammaLevel)',
	),
	'picture-blackGammaLevel': rotaryUpDownResetPreset(
		'blackGammaLevelAdjust',
		'Black Gamma Level - tap to reset (0)',
		'Black\\nGamma\\n$(sony-visca:blackGammaLevel)',
	),
	'picture-blackLevel': rotaryUpDownResetPreset(
		'blackLevelAdjust',
		'Black Level - tap to reset (0)',
		'Black\\nLevel\\n$(sony-visca:blackLevel)',
	),
	'panTilt-panDial': rotaryDialPreset(
		'Pan - turn to pan, hold and turn for fine steps, tap to center pan',
		'Pan\\n$(sony-visca:panDegrees)°',
		'pan',
		[{ actionId: 'ptStep', options: { dir: 'left', step: 1, fineStep: 1, speed: 12 } }],
		[{ actionId: 'ptStep', options: { dir: 'right', step: 1, fineStep: 1, speed: 12 } }],
	),
	'panTilt-tiltDial': rotaryDialPreset(
		'Tilt - turn to tilt, hold and turn for fine steps, tap to level tilt',
		'Tilt\\n$(sony-visca:tiltDegrees)°',
		'tilt',
		[{ actionId: 'ptStep', options: { dir: 'down', step: 1, fineStep: 1, speed: 12 } }],
		[{ actionId: 'ptStep', options: { dir: 'up', step: 1, fineStep: 1, speed: 12 } }],
	),
	'lens-zoomDial': rotaryDialPreset(
		'Zoom - turn to zoom, hold and turn for fine steps, tap for full wide',
		'Zoom\\n$(sony-visca:zoomRatio)',
		'zoom',
		[{ actionId: 'zoomNudge', options: { dir: 'out', speed: 4, duration: 150, fineStep: 1 } }],
		[{ actionId: 'zoomNudge', options: { dir: 'in', speed: 4, duration: 150, fineStep: 1 } }],
	),
	'lens-focusDial': rotaryDialPreset(
		'Focus - turn to focus (switches to manual), hold and turn for fine steps, tap to toggle auto/manual',
		'Focus\\n$(sony-visca:focusMode)',
		'focus',
		[{ actionId: 'focusStep', options: { dir: 'near', step: 128, fineStep: 1, manual: true } }],
		[{ actionId: 'focusStep', options: { dir: 'far', step: 128, fineStep: 1, manual: true } }],
	),
	'panTilt-speed': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Pan/Tilt Speed - tap for default',
		style: {
			text: 'Pan/Tilt\\nSpeed\\n$(sony-visca:panSpeed)/$(sony-visca:tiltSpeed)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'panSpeedAdjust',
						options: {
							val: '3',
						},
					},
					{
						actionId: 'tiltSpeedAdjust',
						options: {
							val: '3',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'panSpeedAdjust',
						options: {
							val: '2',
						},
					},
					{
						actionId: 'tiltSpeedAdjust',
						options: {
							val: '2',
						},
					},
				],
				rotate_right: [
					{
						actionId: 'panSpeedAdjust',
						options: {
							val: '1',
						},
					},
					{
						actionId: 'tiltSpeedAdjust',
						options: {
							val: '1',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-zoomSpeed': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Zoom Speed - tap for standard (1)',
		style: {
			text: 'Zoom\\nSpeed\\n$(sony-visca:zoomSpeed)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'zoomSpeedAdjust',
						options: {
							val: '1',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'zoomSpeedAdjust',
						options: {
							val: 'd',
						},
					},
				],
				rotate_right: [
					{
						actionId: 'zoomSpeedAdjust',
						options: {
							val: 'u',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
	'lens-focusSpeed': {
		type: 'simple',
		category: 'Rotation Enabled',
		name: 'Focus Speed - tap for standard (1)',
		style: {
			text: 'Focus\\nSpeed\\n$(sony-visca:focusSpeed)',
			size: '14',
			png64: image_rotary_bg,
			color: COLORS.WHITE,
			bgcolor: COLORS.BLACK,
			show_topbar: false,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'focusSpeedAdjust',
						options: {
							val: '1',
						},
					},
				],
				rotate_left: [
					{
						actionId: 'focusSpeedAdjust',
						options: {
							val: 'd',
						},
					},
				],
				rotate_right: [
					{
						actionId: 'focusSpeedAdjust',
						options: {
							val: 'u',
						},
					},
				],
			},
		],
		feedbacks: [],
	},
}

function formatPresetsMarkdown(title, presets) {
	let markdown = `\n### ${title} Presets\n\n`
	for (const preset in presets) {
		markdown += `- ${presets[preset].name}\n`
	}
	return markdown
}

export function getPresetsMarkdown() {
	let markdown = '## Presets Implemented\n'
	markdown += formatPresetsMarkdown('Pan/Tilt', panTiltPresets)
	markdown += formatPresetsMarkdown('Lens', lensPresets)
	markdown += formatPresetsMarkdown('Exposure', exposurePresets)
	markdown += formatPresetsMarkdown('Color', colorPresets)
	markdown += formatPresetsMarkdown('System', systemPresets)
	markdown +=
		'\n### Camera Presets\n\n' +
		'- Presets 1-64 are available\n' +
		'- Tap to recall or hold for 2 seconds to save. When a camera preset button is held for 2 seconds, all camera preset buttons will highlight yellow indicating the preset is saved and you can let go.\\*\n' +
		'- Presets using presetSelector variable\n' +
		'- Preset Selector Set, Increment and Decrement\n'
	markdown += formatPresetsMarkdown('Rotation Enabled', rotationEnabledPresets)
	markdown +=
		'\n_Rotation enabled presets are intended for devices like the Stream Deck+ and the Loupe Deck Live that have knobs. Rotate Left decreases the value, Rotate Right increases, and Tapping the knob defaults the setting._\n'

	return markdown
}
