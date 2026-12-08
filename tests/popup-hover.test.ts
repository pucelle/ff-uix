import {expect, it, vi} from 'vitest'
import {parseHTML} from 'linkedom'
import {PopupTriggerBinder} from '../src/bindings/popup-helpers/popup-binder'
import {DEFAULT_POPUP_OPTIONS, PopupOptions} from '../src/bindings/popup'


it('opens hover popups for a mouse and ignores both events from a touch tap', () => {
	let {document, Event} = parseHTML('<button>Hint</button>')
	let trigger = document.querySelector('button')!
	let onWillShow = vi.fn()
	let binder = new PopupTriggerBinder(trigger, {
		onWillShow,
		onWillHide: vi.fn(),
		onImmediateHide: vi.fn(),
		onCancelShow: vi.fn(),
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

	binder.clear()
	trigger.dispatchEvent(mouse)
	expect(onWillShow).toHaveBeenCalledOnce()
})
