import {LiveRenderer} from './repeat-helpers/live-renderer'
import {effect} from 'lupos'
import {PartialRepeat} from './partial-repeat'
import {URLUtils} from 'ff-kit'
import {IN_SSR, setSSRPaging} from 'lupos.html'


/** 
 * `<LiveRepeat>` dynamically renders visible portions of data in list format.
 * 
 * Compared to `<Repeat>`, `<LiveRepeat>` renders only visible data items and
 * dynamically updates them during user scrolling.
 * 
 * Compared to `<PartialRepeat>`, `<LiveRepeat>` is more efficient but
 * requires it's the only content of whole scroller, and supports `paging`.
 * So it is more fits for rendering
 * huge complex contents.
 * 
 * Some restrictions you need to know:
 * - `<LiveRepeat>` must be contained in a scroller element with `overflow: auto / scroll`.
 * - `<LiveRepeat>` must be the only child of the scroller element.
 * - `<LiveRepeat>` must in `absolute` position.
 * - `<LiveRepeat>` must have no margin, but can have padding set.
 * - The scroller element must not in `static` position.
 */
export class LiveRepeat<T = any, E = {}> extends PartialRepeat<T, E> {

	/** Partial content renderer. */
	declare protected renderer: LiveRenderer

	/** Spacer for the height of the whole scroll area. */
	declare protected spacers: HTMLDivElement[] | null

	/** The extra extent to render beyond the viewport, in pixels. */
	override reservedPixels: number = 400

	/**
	 * Whether partial rendering content as follower,
	 * so the partial renderer only renders by current scroll position,
	 * and will never cause scroll position change.
	 * Normally can use it at secondary columns of waterfall layout.
	 */
	readonly asFollower: boolean = false

	/**
	 * If provided, it specifies the suggested end position,
	 * to indicate the size of each item.
	 * The size has no need to represent real size,
	 * only represents the mutable part would be enough.
	 * Which means: can ignores shared paddings or margins.
	 */
	preEndPositions: number[] | null = null

	/**
	 * When paging becomes true, url part `?page=3` will cause
	 * scroll to start index as `reservedCount * 2`.
	 * Note only one paging Component is allowed in each page.
	 * Note you'd better set `reservedCount` to at least 1.5x item count for each page.
	 */
	paging: boolean = false

	/** Apply `preEndPositions` to renderer. */
	@effect
	protected applyPreEndPositions() {
		this.renderer.measurement.preEndPositions = this.preEndPositions
		this.renderer.requestRender()
	}

	/** Prepare the renderer's spacer without changing the DOM during hydration. */
	protected override initSpacers() {
		if (IN_SSR || this.asFollower || this.spacers) {
			return
		}

		let spacer = document.createElement('div')
		spacer.style.cssText = 'position: absolute; left: 0; top: 0; width: 1px; visibility: hidden;'
		spacer.setAttribute('aria-hidden', 'true')
		this.spacers = [spacer]
	}

	/** Attach the spacer after the rows hydrate and before the renderer measures them. */
	protected override attachSpacers() {
		let spacer = this.spacers?.[0]
		if (spacer && this.connected && spacer.parentNode !== this.scroller) {
			this.scroller.prepend(spacer)
		}
	}

	/** Returns the direct child of the scroller, such as a table wrapping a row group. */
	protected override getSlider(scroller: HTMLElement): HTMLElement {
		let slider = this.el
		while (slider.parentElement && slider.parentElement !== scroller) {
			slider = slider.parentElement
		}

		return slider
	}

	/** Creates a renderer for the whole scroller and applies the initial page once. */
	protected override createRenderer(scroller: HTMLElement, slider: HTMLElement): LiveRenderer {
		let renderer = new LiveRenderer(
			this.getRendererOptions(scroller, slider),
			this.spacers?.[0] ?? null,
			this.asFollower
		)

		if (this.paging && !this.renderer) {

			// The page query will be replaced by router,
			// so no need to replace page query here.
			let page = Number(URLUtils.parseQuery(location.search).page)
			if (Number.isSafeInteger(page) && page > 1) {
				renderer.setRenderIndex(this.minimumRenderCount * (page - 1))
			}
		}

		return renderer
	}

	/** Apply SSR paging state. */
	protected override onUpdated() {
		super.onUpdated()

		if (IN_SSR && this.paging) {
			let count = this.data?.length ?? 0
			let totalPage = Math.ceil(count / this.minimumRenderCount)

			// The final slice may shift backward, so check its end instead of its page number.
			if (totalPage > 1 && this.endIndex < count) {
				setSSRPaging({
					current: Math.floor(this.startIndex / this.minimumRenderCount) + 1,
					total: totalPage,
				})
			}
			else {
				setSSRPaging(null)
			}
		}
	}
}
