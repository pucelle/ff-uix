import {expect, it, vi} from 'vitest'
import {PopupStacker} from 'ff-kit'
import {parseHTML} from 'linkedom'
import {PopupTriggerBinder} from '../src/bindings/popup-helpers/popup-binder'
import {DEFAULT_POPUP_OPTIONS, PopupOptions} from '../src/bindings/popup'


it('opens hover popups for a mouse and ignores both events from a touch tap', () => {
	let {document, Event} = parseHTML('<button>Hint</button>')
	let trigger = document.querySelector('button')!
	let onWillShow = vi.fn()
	let onCancelShow = vi.fn()
	let binder = new PopupTriggerBinder(trigger, {
		onWillShow,
		onWillHide: vi.fn(),
		onImmediateHide: vi.fn(),
		onCancelShow,
		onToggleShowHide: vi.fn(),
		canDismiss: () => true,
		getOptions: () => DEFAULT_POPUP_OPTIONS as PopupOptions,
	})

	let touch = new Event('pointerenter')
	let mouse = new Event('pointerenter')
	Object.defineProperty(touch, 'pointerType', {value: 'touch'})
	Object.defineProperty(mouse, 'pointerType', {value: 'mouse'})

	binder.bindEnter()

	trigger.dispatchEvent(touch)
	trigger.dispatchEvent(new Event('mouseenter'))
	expect(onWillShow).not.toHaveBeenCalled()

	trigger.dispatchEvent(mouse)
	expect(onWillShow).toHaveBeenCalledOnce()

	binder.bindLeaveBeforeShow()
	let touchLeave = new Event('pointerleave')
	Object.defineProperty(touchLeave, 'pointerType', {value: 'touch'})
	trigger.dispatchEvent(touchLeave)
	expect(onCancelShow).not.toHaveBeenCalled()

	let mouseLeave = new Event('pointerleave')
	Object.defineProperty(mouseLeave, 'pointerType', {value: 'mouse'})
	trigger.dispatchEvent(mouseLeave)
	trigger.dispatchEvent(mouseLeave)
	expect(onCancelShow).toHaveBeenCalledOnce()

	binder.clear()
	trigger.dispatchEvent(mouse)
	expect(onWillShow).toHaveBeenCalledOnce()
})


it('releases a hover lock before the next pointerenter without hiding the popup early', () => {
	let {document, Event} = parseHTML('<html><body><button></button><div></div><button></button></body></html>')
	let [trigger, content, next] = Array.from(document.body.children)

	/** Sends the pointer event that precedes the corresponding mouseleave. */
	function leave(element: Element, target: Element, pointerType = 'mouse') {
		let event = new Event('pointerleave')
		Object.defineProperties(event, {pointerType: {value: pointerType}, relatedTarget: {value: target}})
		element.dispatchEvent(event)
	}

	let onImmediateHide = vi.fn()
	let binder = new PopupTriggerBinder(trigger, {
		onWillShow: vi.fn(),
		onWillHide: vi.fn(),
		onImmediateHide,
		onCancelShow: vi.fn(),
		onToggleShowHide: vi.fn(),
		canDismiss: () => true,
		getOptions: () => DEFAULT_POPUP_OPTIONS as PopupOptions,
	})

	vi.stubGlobal('document', document)
	try {
		binder.bindLeave(200, content)
		for (let element of [trigger, content]) {
			element.dispatchEvent(new Event('pointerenter'))
			leave(element, next, 'touch')
			expect(PopupStacker.hasLocked(trigger)).toBe(true)

			leave(element, element === trigger ? content : trigger)
			expect(PopupStacker.hasLocked(trigger)).toBe(true)

			// The next trigger checks the cache before the browser dispatches mouseleave.
			leave(element, next)
			expect(PopupStacker.hasLocked(trigger)).toBe(false)
			expect(onImmediateHide).not.toHaveBeenCalled()
		}

		binder.clear()
		PopupStacker.onEnter(trigger, content)
		leave(trigger, next)
		leave(content, next)
		expect(PopupStacker.hasLocked(trigger)).toBe(true)
	}
	finally {
		binder.clear()
		PopupStacker.destroy(trigger)
		vi.unstubAllGlobals()
	}
})
