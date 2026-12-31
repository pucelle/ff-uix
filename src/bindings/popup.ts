import {Binding, Part, PartCallbackParameterMask} from 'lupos'
import {RenderResultRenderer, RenderedComponentLike, IN_SSR} from 'lupos.html'
import {AnchorAligner, AnchorPosition, AnchorAlignerOptions, PopupStacker, ObjectUtils, DOMUtils, Direction, parseAlignDirections} from 'ff-kit'
import {device} from '../tools/device'
import {Popup} from '../components/popup'
import * as SharedPopups from './popup-helpers/shared-popups'
import {PopupRenderer} from './popup-helpers/popup-renderer'
import {PopupState} from './popup-helpers/popup-state'
import {PopupTriggerBinder, TriggerType} from './popup-helpers/popup-binder'
export {TriggerType}


/** Disclosures owned by fillDetails, including ones supplied by the caller. */
const PopupDetails = new WeakSet<Element>()


/** Whether this element is inside a server-rendered popup copy. */
export function isInPopupDetails(el: Element): boolean {
	if (IN_SSR) {
		for (let details = el.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
			if (PopupDetails.has(details)) {
				return true
			}
		}
	}

	return false
}


/** Options for `:popup`. */
export interface PopupOptions extends AnchorAlignerOptions {

	/** Render the top-level popup content into a disclosure during SSR. */
	fillDetails?: boolean

	/** Whether popup content will be aligned to follow trigger events.
	 * Default value is `false`.
	 */
	followEvents: boolean

	/** 
	 * If specified, all the `:popup` binding with same key will
	 * try to share and reuse one popup content.
	 * Even can't reuse, it also destroy old one immediately and create new one.
	 * 
	 * If `key` provided, all same-keyed share popup content, `cacheable` will not work.
	 * 
	 * It's useful when there are many same-type popup contents existing,
	 * and you'd like only one of them exist to reduce disturb.
	 */
	key?: string

	/** 
	 * By which interaction type trigger the popup.
	 * Can be one of `hover | click | focus | contextmenu | none`.
	 * You should not change it after `:popup` initialized.
	 * Note when use `focus` type trigger, you must ensure element can get focus.
	 * Default value is `hover`.
	 */
	trigger: TriggerType

	/** 
	 * Use click instead hover trigger when without a mouse,
	 * and vertical placement on portrait phones.
	 * Defaults to true.
	 */
	touchFallback?: boolean

	/** 
	 * Delay showing in milliseconds, such that mouse hover unexpected will not cause layer popup.
	 * Only for `hover` and `focus` trigger types.
	 * For `hold` trigger type, it controls the hold time before trigger.
	 * Default value is `100`.
	 */
	showDelay: number

	/** 
	 * Delay hiding in milliseconds, such that mouse hover from `el` to `layer` will not cause it flush.
	 * Default value is `100`.
	 * 
	 * Note if this value is too small, and popup element has no transition set,
	 * will cause click event on popup descendant element not fired.
	 */
	hideDelay: number

	/** 
	 * If specified as `true`, will show popup immediately.
	 * Only works when initializing.
	 * Default value is `false`.
	 */
	showImmediately: boolean

	/** 
	 * If specified as `true`, popup element will get focus after pop-up.
	 * Only work when popup element can get focus.
	 * Default value is `false`.
	 */
	autoFocus: boolean

	/** 
	 * If specified as `true`, popup get hidden after click at.
	 * Default value is `false`.
	 */
	autoHide: boolean

	/** 
	 * Whether the popup element is pointable and can interact with mouse.
	 * If specifies as `false`, popup element will be applied `pointer-events: none`.
	 * If specifies as `true`, popup element will be applied `pointer-events: auto`.
	 * Default value is `undefined`, means leave it to be handled by CSS.
	 */
	pointable?: boolean

	/** 
	 * Whether caches the popup content after it hides,
	 * So later my reuse it when rendering same content.
	 * Especially when the popup-content is expensive to render.
	 * 
	 * If `key` provided, all same-keyed share popup content, `cacheable` will not work.
	 * 
	 * Default value is `false`.
	 */
	cacheable: boolean

	/** 
	 * If specified as `true`, will keep the popup visible once popup opened,
	 * until this value becomes `false`, or hide popup manually.
	 * If `keepVisible` is true, it prevents `key` based popup sharing,
	 * and prevents `stickToEdges`.
	 * Default value is `false`.
	 */
	keepVisible: boolean

	/** If specified, only when event target element match this selector then trigger popup action. */
	matchSelector?: string

	/** When popup is active, will apply this class name to trigger element. */
	activeClassName?: string

	/** The selector to select self or parental element to put `activeClassName`. */
	activeSelector?: string | string[]

	/** Expose the open state as aria-expanded on the trigger element. */
	ariaExpanded?: boolean

	/** Fire after `opened` state of popup binding changed. */
	onOpenedChange?: (opened: boolean) => void

	/** Fire after `opened` state of popup binding becomes `true`. */
	onOpened?: () => void

	/** Fire after `opened` state of popup binding becomes `false`. */
	onClosed?: () => void

	/** Fire before align popup content with trigger element. */
	onWillAlign?: (content: Popup) => void
}


/** Default popup options. */
export const DEFAULT_POPUP_OPTIONS: Partial<PopupOptions> = {

	position: 'b',
	edgeGaps: 10,	// To match the default gaps of `.popup`.

	followEvents: false, 
	trigger: 'hover',
	touchFallback: true,
	showDelay: 0,
	hideDelay: 100,
	showImmediately: false,
	autoFocus: false,
	autoHide: false,
	cacheable: false,
	keepVisible: false,
}


/**
 * A `:popup` binding can bind trigger element with it's popup content,
 * and make popup content get popped-up when interact with trigger element.
 * 
 * `:popup=${html`<Popup />`, ?{...}}`
 * `:popup=${() => html`<Popup />`, ?{...}}`
 * `:popup=${null}` or `:popup=${() => null}` can prevent popup.
 */
export class popup implements Binding, Part {

	/** For overwriting default popup options. */
	static Default: Partial<PopupOptions> = DEFAULT_POPUP_OPTIONS


	readonly el: HTMLElement
	readonly context: any

	protected readonly state: PopupState
	protected readonly binder: PopupTriggerBinder

	protected options: PopupOptions = DEFAULT_POPUP_OPTIONS as PopupOptions
	protected renderer: RenderResultRenderer | null = null
	protected persistVisible: boolean = false

	/** SSR popup content rendered directly into the trigger's disclosure. */
	private detailsContent: RenderedComponentLike | null = null

	/** Whether this binding is responsible for the trigger’s aria-expanded attribute. */
	private ownsAriaExpanded = false

	/** Whether the trigger listeners are connected. */
	private connected = false

	/** Whether this opening uses the portrait phone placement. */
	private useVerticalTouchPlacement = false

	/** The current renderer, which may be shared by triggers with the same key. */
	protected rendered: PopupRenderer | null = null

	/** Current popup component. */
	protected popup: Popup | null = null

	/** Align to current popup. */
	protected aligner: AnchorAligner | null = null

	constructor(el: Element, context: any) {
		this.el = el as HTMLElement
		this.context = context

		this.binder = new PopupTriggerBinder(this.el, {
			onWillShow: this.onWillShow.bind(this),
			onWillHide: this.onWillHide.bind(this),
			onImmediateHide: this.onImmediateHide.bind(this),
			onCancelShow: this.onCancelShow.bind(this),
			onToggleShowHide: this.onToggleShowHide.bind(this),
			getOptions: () => this.options,
			canDismiss: () => !this.shouldKeepVisible(),
		})

		this.state = new PopupState({
			onDoShow: () => {
				this.useVerticalTouchPlacement = this.shouldUsesTouchFallback && device.phone && device.portrait
				this.doShow()
			},
			onDoHide: this.doHide.bind(this),
		})
	}

	/** Whether popup content is opened. */
	get opened() {
		return this.state.opened
	}

	async afterConnectCallback() {
		this.connected = true
		this.updateDetails()
		this.updateAriaExpanded()
		this.bindTrigger()

		if (this.shouldShowImmediately()) {
			this.showPopupLater()
		}
	}

	beforeDisconnectCallback() {
		this.connected = false
		this.detailsContent?.beforeDisconnectCallback(PartCallbackParameterMask.MoveImmediately)

		if (this.opened) {
			this.hidePopup()
		}
		
		this.state.willNotShow()
		this.binder.unbindEnter()
		this.updateAriaExpanded(false)
	}

	/** Whether should show popup content immediately after connected. */
	protected shouldShowImmediately(): boolean {
		if (IN_SSR) {
			return false
		}

		if (!this.renderer) {
			return false
		}

		return this.options.showImmediately
	}

	/** Whether should keep popup content visible always. */
	protected shouldKeepVisible(): boolean {
		if (IN_SSR) {
			return false
		}
		
		if (!this.renderer) {
			return false
		}

		return this.options.keepVisible
	}

	update(renderer: RenderResultRenderer | null, options: Partial<PopupOptions> = {}) {
		let previousFlipDirection = this.options.flipDirection
		this.renderer = renderer
		this.options = {...DEFAULT_POPUP_OPTIONS, ...options} as PopupOptions

		// After trigger type changed.
		if (this.connected && this.binder.trigger !== this.triggerType) {
			this.state.willNotShow()
			this.bindTrigger()

			if (this.opened && this.popup) {
				this.binder.bindLeave(this.options.hideDelay, this.popup.el)
			}
		}

		this.updateDetails()
		this.updateAriaExpanded()

		// If should show immediately and haven't shown.
		if (!this.opened && this.shouldKeepVisible()) {
			this.persistVisible = true

			// Not `showPopup` here, to prevent it affect first frame rendering.
			this.showPopupLater()
		}

		// Disabling a pending renderer must not let its late result reopen the popup.
		else if (this.opened && (
			this.persistVisible && !this.shouldKeepVisible()
			|| !renderer && this.rendered && !this.popup
		)) {
			this.persistVisible = false
			this.hidePopup()
		}
		
		// If popup has popped-up, should update it.
		else if (this.opened && renderer) {
			if (this.aligner && previousFlipDirection !== this.options.flipDirection) {
				this.aligner.updateOptions({...this.aligner.options, flipDirection: this.alignmentFlipDirection})
			}

			this.updatePopup(false)
		}
	}

	/** Check whether this hover popup uses touch activation. */
	private get shouldUsesTouchFallback(): boolean {
		return !IN_SSR && !!this.options.touchFallback && this.options.trigger === 'hover' && !device.mouse
	}

	/** Effective trigger for the current input device. */
	private get triggerType(): TriggerType {
		return this.shouldUsesTouchFallback ? 'click' : this.options.trigger
	}

	/** Bind the configured or touch fallback trigger. */
	private bindTrigger() {
		this.binder.clickToHide = this.options.autoHide
		this.binder.setTriggerType(this.triggerType)
		this.binder.setMatchSelector(this.options.matchSelector)
		this.binder.bindEnter()
	}

	/** Choose the closest vertical placement using the original anchor alignment. */
	private get alignmentPosition(): AnchorPosition {
		let position = this.options.position
		if (!this.useVerticalTouchPlacement || AnchorAligner.getAnchorFaceDirection(position).beVertical) {
			return position
		}

		let [, anchor] = parseAlignDirections(position)
		if (anchor.vertical === Direction.Center) {
			return 'b'
		}

		let side = anchor.vertical === Direction.Top ? 't' : 'b'

		let edge = anchor.horizontal === Direction.Left ? 'l'
			: anchor.horizontal === Direction.Right ? 'r' : 'c'

		return `${side}${edge}` as AnchorPosition
	}

	/** Keep the viewport flip on the placement axis for portrait touch popups. */
	private get alignmentFlipDirection(): AnchorAlignerOptions['flipDirection'] {
		let direction = this.options.flipDirection
		return this.useVerticalTouchPlacement && direction !== 'none' ? 'vertical' : direction
	}

	/** Keep inline content local to this trigger, independent of keyed floating popups. */
	private updateDetails() {

		// Only when IN_SSR, will fill the details.
		if (!IN_SSR
			|| !this.options.fillDetails
			|| !this.renderer
			|| isInPopupDetails(this.el)
		) {
			return
		}

		if (!this.detailsContent) {
			let details = this.el.querySelector<HTMLDetailsElement>(':scope > details')
			if (!details) {
				details = document.createElement('details')
				details.hidden = true
				details.setAttribute('ssr-clean', '')
				this.el.append(details)
			}

			PopupDetails.add(details)
			this.detailsContent = new RenderedComponentLike(this.renderer, this.context, details)
		}

		this.detailsContent.afterConnectCallback(PartCallbackParameterMask.MoveImmediately)
	}

	/** Leave attributes managed by other bindings alone when this popup has not opted in. */
	private updateAriaExpanded(enabled = !!this.options.ariaExpanded && !!this.renderer) {
		if (enabled) {
			this.el.setAttribute('aria-expanded', String(this.opened))
		}
		else if (this.ownsAriaExpanded) {
			this.el.removeAttribute('aria-expanded')
		}

		this.ownsAriaExpanded = enabled
	}

	/** Like mouse enter, and need to show soon. */
	protected onWillShow() {
		this.showPopupLater()
	}

	/** Like mouse leave, and need to hide soon. */
	protected onWillHide() {
		if (this.shouldKeepVisible()) {
			return
		}

		this.hidePopupLater()
	}

	/** Like trigger element become out-view, and need to hide immediately. */
	protected onImmediateHide() {
		if (this.shouldKeepVisible()) {
			return
		}

		this.hidePopup()
	}

	/** 
	 * Although we call it `cancel showing`,
	 * May still be in opened state right now.
	 */
	protected onCancelShow() {
		if (this.opened) {
			this.hidePopup()
		}
		else {
			this.state.willNotShow()
		}
	}

	/** Toggle opened state and show or hide popup content immediately. */
	protected onToggleShowHide() {
		if (this.opened) {
			this.state.hide()
		}
		else {
			this.state.show()
		}
	}

	/** Show popup content after a short time out. */
	showPopupLater() {
		if (!this.renderer) {
			return
		}

		let showDelay = this.options.showDelay
		let key = this.options.key

		// If can reuse exist, show without delay.
		if (key && showDelay > 0 && SharedPopups.isCacheOpened(key)) {
			showDelay = 0
		}

		// If have delay for `click` type trigger, it will feel like a stuck or slow responsive.
		if (this.binder.trigger === 'click' || this.binder.trigger === 'focus') {
			showDelay = 0
		}

		let willShow = this.state.willShow(showDelay)
		if (willShow) {
			this.binder.bindLeaveBeforeShow()
		}
	}

	/** Send a request to show popup content, can be called repeatedly. */
	showPopup() {
		if (!this.renderer) {
			return
		}

		this.state.show()
	}

	/** Send a request to hide popup content after a short time out. */
	hidePopupLater() {
		let hideDelay = this.options.hideDelay
		this.state.willHide(hideDelay)

		// Simulate the leave, so release the lock
		// and can be reused even for `click` trigger.
		PopupStacker.onLeave(this.el)
	}

	/** 
	 * Send a request to hide popup content, can be called repeatedly.
	 * If `immediately`, will not play leave transition.
	 */
	hidePopup(immediately: boolean = false) {
		this.state.hide(immediately)

		// If is playing leave transition, here leave immediately.
		if (immediately && this.rendered) {
			this.rendered.remove(false)
		}
	}

	/** Do show popup action. */
	protected async doShow() {
		if (!this.renderer) {
			this.hidePopup()
			return
		}

		// A rapid reopen can still have the frozen aligner from the previous opening.
		this.aligner?.stop()
		this.aligner = null

		if (this.options.activeClassName) {
			this.getActiveTarget().classList.add(...this.options.activeClassName.split(' '))
		}

		this.updateAriaExpanded()
		this.options.onOpened?.()
		this.options.onOpenedChange?.(true)
		let cacheInDOM = this.createRendered()
		await this.updatePopup(cacheInDOM)
	}

	/** Get the element to set active class name. */
	protected getActiveTarget() {
		if (!this.options.activeSelector) {
			return this.el
		}

		return DOMUtils.quickClosest(this.el, this.options.activeSelector)
	}

	/** 
	 * Create rendered and popup property, and wait for it update complete.
	 * Returned whether are reusing a cache within document.
	 */
	protected createRendered(): boolean {
		let rendered: PopupRenderer
		let insideDOM: boolean = false

		// Find cache, even if current rendered and popup existing, still needs to clear existing cache.
		let cache = this.options.key ? SharedPopups.findCache(this.options.key) : null
		if (cache) {
			insideDOM = cache.connected || cache.disconnecting

			// Not do reuse action it if already using.
			if (cache !== this.rendered) {
				SharedPopups.reuseCache(cache)
			}
			
			rendered = cache
		}
		else {
			rendered = new PopupRenderer(this.renderer, this.context)

			if (this.options.key) {
				SharedPopups.addCache(this.options.key, rendered)
			}
		}

		this.rendered = rendered
		SharedPopups.setCacheUser(rendered, this)
		rendered.onPending = () => this.onPopupPending()

		return insideDOM
	}

	/** 
	 * Update popup content, if haven't rendered, render it firstly.
	 * It can accept an async render content.
	 * If `showImmediately` is true, will not play popup enter transition.
	 */
	protected async updatePopup(showImmediately: boolean) {
		if (!this.opened) {
			return
		}

		let rendered = this.rendered!
		rendered.cancelPending()
		rendered.renderer = this.renderer
		rendered.context = this.context

		if (rendered.connected) {
			rendered.willUpdate()
		}
		else {

			// Enter transitions need the document's animation timeline.
			if (!showImmediately && !document.body.contains(rendered.el)) {
				document.body.append(rendered.el)
			}

			let connected = await rendered.connectManually(!showImmediately)
			if (!connected || !this.opened || SharedPopups.getCacheUser(rendered) !== this) {
				return
			}

			// The initial update can finish before the asynchronous root arrives.
			rendered.onContent = () => this.onPopupContent(rendered)
			rendered.notifyContent()
		}
	}

	/** Releases the previous content while keeping the trigger dismissible during loading. */
	private onPopupPending() {
		if (this.popup) {
			this.releasePopup()
			this.binder.unbindLeave()
			this.aligner?.stop()
			this.aligner = null
			
			PopupStacker.destroy(this.el)
		}

		if (this.binder.trigger === 'hover') {
			this.binder.bindLeaveBeforeShow()
		}
		else {
			this.binder.bindLeave(this.options.hideDelay, this.rendered!.el)
		}
	}

	/** Attaches only the current owner's popup once its root has been installed. */
	private onPopupContent(rendered: PopupRenderer) {
		if (!this.opened || SharedPopups.getCacheUser(rendered) !== this) {
			return
		}

		let popup = rendered.getAs(Popup)
		if (!popup) {
			this.hidePopup()
			return
		}

		// Update popup properties.
		let position = this.aligner?.options.position ?? this.alignmentPosition
		popup.triangleDirection = AnchorAligner.getAnchorFaceDirection(position).opposite.toBoxOffsetKey()!
		
		// Set to none only when `pointable` is `false`.
		if (this.options.pointable !== undefined) {
			popup.el.style.pointerEvents = this.options.pointable ? 'auto' : 'none'
		}

		// A rapid reopen can reuse the same component after clearUsage released its trigger.
		if (popup !== this.popup || SharedPopups.getPopupUser(popup) !== this) {
			this.popup = popup
			SharedPopups.setPopupUser(popup, this)
			popup.on('will-disconnect', this.hidePopup, this)

			// The root is connected before its children have finished rendering.
			popup.whenUpdated(() => {
				if (!this.opened || this.popup !== popup || SharedPopups.getCacheUser(rendered) !== this) {
					return
				}

				PopupStacker.onEnter(this.el, popup.el)
				this.appendPopup()
				this.binder.bindLeave(this.options.hideDelay, popup.el)
				this.alignPopup()
			})
		}
	}

	/** Append popup element into document. */
	protected appendPopup() {
		if (!this.opened) {
			return
		}

		// Although in document, need append to make it in the front,
		// but transition will stop playing.

		// Note here must append rendered, but not popup.
		// Because popup toggles frequently especially when context changes.
		// So if append more content between popup toggles,
		// when disconnect old, it begins to delete nodes from it's first
		// to next marked position, here it's the start of the new popup.
		// So the appended content get removed unexpectedly.
		let alreadyInDOM = document.body.contains(this.rendered!.el)
		let playTransition = !alreadyInDOM

		// Re-append if is not the last child.
		if (this.rendered!.el !== document.body.lastChild) {
			this.rendered!.appendTo(document.body, playTransition)
		}

		// Get focus if needed.
		this.mayGetFocus()
	}

	/** Align popup content, returns whether align successfully. */
	protected alignPopup() {
		if (!this.opened) {
			return
		}

		this.options.onWillAlign?.(this.popup!)

		// Update aligner if required.
		if (!this.aligner || this.aligner.target !== this.popup!.el) {
			if (this.aligner) {
				this.aligner.stop()
			}

			this.aligner = new AnchorAligner(this.popup!.el, this.getAlignerOptions())
		}

		if (this.options.followEvents) {
			let event = this.binder.getLatestTriggerEvent()
			if (event) {
				this.aligner.alignToEvent(event)
			}
		}
		else {
			this.aligner.alignTo(this.el)
		}
	}

	/** Get options for Aligner. */
	protected getAlignerOptions(): Partial<AnchorAlignerOptions> {
		let triangle = this.popup!.el.querySelector("[class*='triangle']") as HTMLElement | null
		let keepVisible = this.shouldKeepVisible()

		return ObjectUtils.cleanEmptyValues({
			position: this.alignmentPosition,
			gaps: this.options?.gaps,
			edgeGaps: this.options?.edgeGaps,
			stickToEdges: this.options?.stickToEdges && !keepVisible,
			flipDirection: this.alignmentFlipDirection,
			fixedTriangle: this.options?.fixedTriangle,
			triangle: triangle ?? undefined,
			reAnchor: this.options?.reAnchor,
			reTarget: this.options?.reTarget,
			onAbort: () => this.hidePopup(true),
		})
	}

	/** Make element of popup content get focus if possible. */
	protected mayGetFocus() {
		let trigger = this.binder.trigger
		let popupEl = this.popup!.el

		if (this.options.autoFocus
			&& (trigger !== 'hover' && trigger !== 'focus')
			&& popupEl.tabIndex >= 0
		) {
			popupEl.focus()
		}
	}
	

	/** Do hide popup action. */
	protected async doHide(immediately: boolean) {
		// Hold placement before close callbacks can hide or remove the trigger.
		this.aligner?.freeze()

		if (this.options.activeClassName) {
			this.getActiveTarget().classList.remove(this.options.activeClassName)
		}

		this.updateAriaExpanded()
		this.options.onClosed?.()
		this.options.onOpenedChange?.(false)
		this.binder.unbindLeaveBeforeShow()
		this.binder.unbindLeave()

		// Release popup group by trigger element.
		PopupStacker.destroy(this.el)

		// Only remove popup is not enough.
		// Rendered content to be referenced as a slot content by popup,
		let promise = this.rendered?.remove(!immediately)

		// Must clear usage immediately.
		this.clearUsage()
		
		// After transition end, stop alignment.
		if (promise) {
			await promise
		}

		// Clear rendered and popup.
		// May need to clear transition immediately later,
		// so here clear after transition end.
		if (!this.opened) {
			this.clearPopup()
		}
	}

	/** Clear usage of shared popups. */
	protected clearUsage() {
		if (this.rendered) {
			this.rendered.onPending = null
			this.rendered.onContent = null
			SharedPopups.clearCacheUser(this.rendered)
		}

		this.releasePopup()
	}

	/** Detaches the close listener when the root changes or the binding closes. */
	private releasePopup() {
		if (this.popup) {
			this.popup.off('will-disconnect', this.hidePopup, this)
			SharedPopups.clearPopupUser(this.popup)
			this.popup = null
		}
	}

	/** Clears popup content, reset to initial state. */
	protected clearPopup() {
		if (this.rendered) {
			this.rendered = null
		}

		if (this.aligner) {
			this.aligner.stop()
			this.aligner = null
		}
	}

	/** Returns whether the popup-content can be reused by key. */
	canPopupReuse(): boolean {
		if (!this.options.key) {
			return false
		}

		// opened, and mouse still in.
		if (this.opened
			&& PopupStacker.hasLocked(this.el)
		) {
			return false
		}

		if (this.shouldKeepVisible()) {
			return false
		}

		return true
	}
}
