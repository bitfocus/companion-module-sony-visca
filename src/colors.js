import { combineRgb } from '@companion-module/base'

export const COLORS = {
	BLACK: combineRgb(0, 0, 0),
	DARKER_GRAY: combineRgb(48, 48, 48),
	DARK_GRAY: combineRgb(72, 72, 72),
	GRAY: combineRgb(128, 128, 128),
	WHITE: combineRgb(255, 255, 255),

	RED: combineRgb(255, 0, 0),
	DARK_RED: combineRgb(102, 0, 0),
	MEDIUM_RED: combineRgb(153, 0, 0),
	PALE_RED: combineRgb(255, 128, 128),

	ORANGE: combineRgb(255, 128, 0),
	DARK_ORANGE: combineRgb(223, 85, 0),
	PALE_ORANGE: combineRgb(255, 191, 128),

	YELLOW: combineRgb(255, 255, 0),
	DARK_YELLOW: combineRgb(102, 102, 0),
	PALE_YELLOW: combineRgb(255, 255, 128),

	GREEN: combineRgb(0, 255, 0),
	DARK_GREEN: combineRgb(0, 51, 0),
	MEDIUM_GREEN: combineRgb(0, 102, 0),
	PALE_GREEN: combineRgb(128, 255, 128),

	BLUE: combineRgb(0, 0, 255),
	DARK_BLUE: combineRgb(0, 0, 102),
	CHARCOAL: combineRgb(54, 69, 79),
	MEDIUM_BLUE: combineRgb(0, 0, 153),
	SLATE: combineRgb(112, 128, 144),
	PALE_BLUE: combineRgb(128, 128, 255),

	CYAN: combineRgb(0, 255, 255),

	MAGENTA: combineRgb(255, 0, 255),
	PALE_MAGENTA: combineRgb(255, 128, 255),
}

/**
 * Normalize a colour from config into the number form preset styles require.
 * Older configs (or colorpicker defaults) may hold CSS hex strings like '#777788'.
 */
export function toColorNumber(value, fallback) {
	if (typeof value === 'number' && Number.isFinite(value)) return value & 0xffffff
	if (typeof value === 'string') {
		const m = value.trim().match(/^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i)
		if (m) return parseInt(m[1], 16)
		const short = value.trim().match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i)
		if (short) return parseInt(short[1] + short[1] + short[2] + short[2] + short[3] + short[3], 16)
	}
	return fallback
}

// WCAG relative luminance of a 0xRRGGBB colour
function luminance(color) {
	const channel = (c) => {
		const s = c / 255
		return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
	}
	return 0.2126 * channel((color >> 16) & 0xff) + 0.7152 * channel((color >> 8) & 0xff) + 0.0722 * channel(color & 0xff)
}

function contrastRatio(a, b) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
	return (hi + 0.05) / (lo + 0.05)
}

/**
 * Keep the chosen text colour when it is readable on the background; otherwise fall back to
 * black or white, whichever contrasts more. Avoids e.g. white text on a light highlight colour.
 */
export function readableTextColor(text, bg) {
	if (contrastRatio(text, bg) >= 3) return text
	return contrastRatio(0x000000, bg) >= contrastRatio(0xffffff, bg) ? 0x000000 : 0xffffff
}
