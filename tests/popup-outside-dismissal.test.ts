import {afterEach, describe, expect, it, vi} from 'vitest'
import {parseHTML} from 'linkedom'
import {PopupStacker} from 'ff-kit'
import {PopupTriggerBinder} from '../src/bindings/popup-helpers/popup-binder'
import {DEFAULT_POPUP_OPTIONS} from '../src/bindings/popup'
import type {PopupOptions} from '../src/bindings/popup'


/** Bind a click popup to a window event target without rendering the popup component. */
function bindPopup() {
	let {document} = parseHTML('<button id="trigger"></button><div id="popup"><button id="nested"></button></div><a id="outside" href="/next"></a><div id="submenu"></div>')
	let trigger = document.querySelector('#trigger')!
	let popup = document.querySelector('#popup')!
	let outside = document.querySelector('#outside')!
	let nested = document.querySelector('#nested')!
	let submenu = document.querySelector('#submenu')!
	let viewport = new EventTarget()
	let page = new EventTarget()
	vi.stubGlobal('document', page)
	vi.stubGlobal('window', viewport)

	let canDismiss = vi.fn(() => true)
	let onWillHide = vi.fn()
	let onImmediateHide = vi.fn(() => binder.clear())
	let binder = new PopupTriggerBinder(trigger, {
		onWillShow: vi.fn(),
		onWillHide,
		onImmediateHide,
		onCancelShow: vi.fn(),
		onToggleShowHide: vi.fn(),
		canDismiss,
		getOptions: () => DEFAULT_POPUP_OPTIONS as PopupOptions,
	})

	binder.setTriggerType('click')
	binder.bindLeave(100, popup)

	return {binder, viewport, page, trigger, popup, outside, nested, submenu, canDismiss, onWillHide, onImmediateHide}
}


/** Send a cancelable event with the requested content target. */
function press(viewport: EventTarget, target: Element, type: string = 'touchstart') {
	let event = new Event(type, {bubbles: true, cancelable: true})
	Object.defineProperty(event, 'target', {value: target})
	viewport.dispatchEvent(event)
	return event
}


describe('popup outside dismissal', () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it('consumes the outside touch and releases the capture listener on close', () => {
		let {viewport, outside, onImmediateHide} = bindPopup()

		expect(press(viewport, outside).defaultPrevented).toBe(true)
		expect(onImmediateHide).toHaveBeenCalledOnce()
		expect(press(viewport, outside).defaultPrevented).toBe(false)
	})

	it('lets a desktop mouse press through and schedules dismissal', () => {
		let {binder, page, outside, onWillHide, onImmediateHide} = bindPopup()

		expect(press(page, outside, 'mousedown').defaultPrevented).toBe(false)
		expect(onWillHide).toHaveBeenCalledOnce()
		expect(onImmediateHide).not.toHaveBeenCalled()
		binder.clear()
	})

	it('lets touches on the trigger and popup through even when auto-hide is enabled', () => {
		let {binder, viewport, page, trigger, nested, onWillHide, onImmediateHide} = bindPopup()
		binder.clickToHide = true

		expect(press(viewport, trigger).defaultPrevented).toBe(false)
		expect(press(viewport, nested).defaultPrevented).toBe(false)
		expect(onWillHide).not.toHaveBeenCalled()
		expect(press(page, nested, 'mousedown').defaultPrevented).toBe(false)
		expect(onWillHide).toHaveBeenCalledOnce()
		expect(onImmediateHide).not.toHaveBeenCalled()
		binder.clear()
	})

	it('allows touches in a nested popup and outside a popup kept visible', () => {
		let {binder, viewport, submenu, nested, outside, canDismiss, onImmediateHide} = bindPopup()
		PopupStacker.onEnter(nested, submenu)

		expect(press(viewport, submenu).defaultPrevented).toBe(false)
		canDismiss.mockReturnValue(false)
		expect(press(viewport, outside).defaultPrevented).toBe(false)
		expect(onImmediateHide).not.toHaveBeenCalled()

		PopupStacker.destroy(nested)
		binder.clear()
	})
})
