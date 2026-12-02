// Helper to wrap a bare value for the API 2.0 option format
const val = (v) => ({ isExpression: false, value: v })

// Helper to read the inner value from an API 2.0 option
const unwrap = (opt) => opt?.value

export const UpgradeScripts = [
	/*
	 * Place your upgrade scripts here
	 * Remember that once it has been added it cannot be removed!
	 */

	// Position 0 — v2.3.0 placeholder (do not remove or reorder)
	function pre230(_context, _props) {
		return { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }
	},

	// Position 1 — v2.3.x action/feedback migrations (do not remove or reorder)
	function v23x(_context, props) {
		const result = {
			updatedActions: [],
			updatedConfig: null,
			updatedFeedbacks: [],
		}

		for (const action of props.actions) {
			switch (action.actionId) {
				// ### Pan/Tilt ###
				case 'ptSpeedU':
					action.actionId = 'panTiltSpeedAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'ptSpeedD':
					action.actionId = 'panTiltSpeedAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break

				// ### Lens ###
				case 'ciZoom':
					action.actionId = 'zoomMode'
					action.options = { mode: val(unwrap(action.options.bol) == '1' ? '4' : '3') }
					result.updatedActions.push(action)
					break

				// ### Exposure ###
				case 'gainU':
					action.actionId = 'gainAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'gainD':
					action.actionId = 'gainAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'irisU':
					action.actionId = 'irisAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'irisD':
					action.actionId = 'irisAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'shutU':
					action.actionId = 'shutterAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'shutD':
					action.actionId = 'shutterAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'brightnessU':
					action.actionId = 'brightnessAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'brightnessD':
					action.actionId = 'brightnessAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'aperture':
					if (unwrap(action.options.val) == '0') {
						action.options.val = val('3')
					}
					result.updatedActions.push(action)
					break
				case 'apertureU':
					action.actionId = 'aperture'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'apertureD':
					action.actionId = 'aperture'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'exposureCompU':
					action.actionId = 'exposureComp'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'exposureCompD':
					action.actionId = 'exposureComp'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'exposureCompReset':
					action.actionId = 'exposureComp'
					action.options = { val: val('3') }
					result.updatedActions.push(action)
					break

				// ### Color ###
				case 'wbIndoor':
					action.actionId = 'whiteBal'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'wbOutdoor':
					action.actionId = 'whiteBal'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'wbRedUp':
					action.actionId = 'wbAdjust'
					action.options = { rb: val('r'), val: val('1') }
					result.updatedActions.push(action)
					break
				case 'wbRedDown':
					action.actionId = 'wbAdjust'
					action.options = { rb: val('r'), val: val('2') }
					result.updatedActions.push(action)
					break
				case 'wbBlueUp':
					action.actionId = 'wbAdjust'
					action.options = { rb: val('b'), val: val('1') }
					result.updatedActions.push(action)
					break
				case 'wbBlueDown':
					action.actionId = 'wbAdjust'
					action.options = { rb: val('b'), val: val('2') }
					result.updatedActions.push(action)
					break
				case 'wbRedS':
					action.actionId = 'wbCustom'
					action.options = { rSet: val(true), val: action.options.rVal, bSet: val(false) }
					result.updatedActions.push(action)
					break
				case 'wbBlueS':
					action.actionId = 'wbCustom'
					action.options = { bSet: val(true), val: action.options.bVal, rSet: val(false) }
					result.updatedActions.push(action)
					break
				case 'wbCustom':
					if (action.options.rSet === undefined && action.options.bSet === undefined) {
						action.options.rSet = val(true)
						action.options.bSet = val(true)
						result.updatedActions.push(action)
					}
					break
				case 'wbOffsetUp':
					action.actionId = 'wbOffsetAdjust'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'wbOffsetDown':
					action.actionId = 'wbOffsetAdjust'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'wbOffsetReset':
					action.actionId = 'wbOffsetAdjust'
					action.options = { val: val('3') }
					result.updatedActions.push(action)
					break

				// ### Presets ###

				// case 'savePsetLongPress':

				// ### Misc ###
				case 'camOn':
					action.actionId = 'cameraPower'
					action.options = { val: val('02') }
					result.updatedActions.push(action)
					break
				case 'camOff':
					action.actionId = 'cameraPower'
					action.options = { val: val('03') }
					result.updatedActions.push(action)
					break
				case 'menuToggle':
					action.actionId = 'menu'
					action.options = { val: val('1') }
					result.updatedActions.push(action)
					break
				case 'menuEnter':
					action.actionId = 'menu'
					action.options = { val: val('2') }
					result.updatedActions.push(action)
					break
				case 'setHeldFeedback':
					action.actionId = 'buttonFeedback'
					action.options = { bol: val('1') }
					result.updatedActions.push(action)
					break
				case 'clearHeldFeedback':
					action.actionId = 'buttonFeedback'
					action.options = { bol: val('0') }
					result.updatedActions.push(action)
					break
			}
		}
		for (const feedback of props.feedbacks) {
			switch (feedback.feedbackId) {
				case 'zoomMode':
				case 'exposureAuto':
				case 'exposureIrisPriority':
				case 'exposureShutterPriority':
				case 'exposureGainPriority':
				case 'exposureCompOnOff':
				case 'backlightCompOnOff':
				case 'spotlightCompOnOff':
					feedback.feedbackId = ''
					feedback.options = {}
					result.updatedFeedbacks.push(feedback)
					break
				case 'autoFocus':
					feedback.feedbackId = 'manualFocus'
					feedback.options = {}
					result.updatedFeedbacks.push(feedback)
					break
			}
		}
		return result
	},

	// Position 2 — v2.8.0 combined migrations
	function v280(_context, props) {
		const result = { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }

		// Migrate 'other' model to 'other_all'
		if (props.config?.model === 'other') {
			props.config.model = 'other_all'
			result.updatedConfig = { ...props.config }
		}

		// Migrate exposure feedbacks
		for (const feedback of props.feedbacks) {
			switch (feedback.feedbackId) {
				case 'exposureManual':
					feedback.feedbackId = 'exposureMode'
					feedback.options = { mode: val('Manual') }
					result.updatedFeedbacks.push(feedback)
					break
				case 'autoExposureOn':
					feedback.feedbackId = 'exposureMode'
					feedback.options = { mode: val('Auto') }
					result.updatedFeedbacks.push(feedback)
					break
			}
		}

		// Set default preset colors for configs that predate the colorpicker fields
		if (props.config && !props.config.presetColorText) {
			result.updatedConfig = {
				...(result.updatedConfig ?? props.config),
				presetColorText: 0xffffff, // white
				presetColorBG: 0x36454f, // charcoal
			}
		}
		if (props.config && props.config.presetSelectedText == null) {
			result.updatedConfig = {
				...(result.updatedConfig ?? props.config),
				presetSelectedText: 0xffffff, // white
				presetSelectedBG: 0x777788,
			}
		}

		return result
	},

	// Position 3 — v2.12.0 preset hex-to-integer migration (#100)
	function v2120(_context, props) {
		const result = { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }

		for (const action of props.actions) {
			switch (action.actionId) {
				case 'savePset':
				case 'recallPset':
				case 'speedPset':
				case 'setPresetSelector': {
					const v = unwrap(action.options.val)
					if (v !== undefined && v !== 'ps' && typeof v === 'string') {
						action.options.val = val(parseInt(v, 16) + 1)
						result.updatedActions.push(action)
					}
					break
				}
				case 'presetSeparateDuration': {
					const v = unwrap(action.options.preset)
					if (v !== undefined && v !== 'ps' && typeof v === 'string') {
						action.options.preset = val(parseInt(v, 16) + 1)
						result.updatedActions.push(action)
					}
					break
				}
			}
		}

		return result
	},

	// Position 4 — camera feedback toggle (#137): existing connections keep feedback on
	function feedbackToggle(_context, props) {
		const result = { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }
		if (props.config && props.config.enableFeedback === undefined) {
			result.updatedConfig = { ...props.config, enableFeedback: true }
		}
		return result
	},

	// Position 5 — Black Level Direct now uses the web UI scale (-48..+48) instead of raw 0..96
	function blackLevelScale(_context, props) {
		const result = { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }
		for (const action of props.actions) {
			// Expressions are left alone: they can't be rescaled safely
			if (action.actionId === 'blackLevelDirect' && !action.options.val?.isExpression) {
				const raw = parseInt(unwrap(action.options.val))
				action.options.val = val(Number.isFinite(raw) ? Math.max(-48, Math.min(48, raw - 48)) : 0)
				result.updatedActions.push(action)
			}
		}
		return result
	},

	// Position 6 — Knee Slope / Gamma Level / Black Gamma Level Direct now use -7..+7 instead of raw 0..14
	function pictureLevelScale(_context, props) {
		const result = { updatedActions: [], updatedConfig: null, updatedFeedbacks: [] }
		for (const action of props.actions) {
			switch (action.actionId) {
				case 'kneeSlopeDirect':
				case 'gammaLevelDirect':
				case 'blackGammaLevel': {
					// Expressions are left alone: they can't be rescaled safely
					if (action.options.val?.isExpression) break
					const raw = parseInt(unwrap(action.options.val))
					action.options.val = val(Number.isFinite(raw) ? Math.max(-7, Math.min(7, raw - 7)) : 0)
					result.updatedActions.push(action)
					break
				}
			}
		}
		return result
	},
]
