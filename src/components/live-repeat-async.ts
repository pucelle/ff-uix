import {effect, trackGet, watch} from 'lupos'
import {LiveRepeat} from './live-repeat'
import {PageDataCountGetter, PageDataGetter, PageDataLoader} from '../data'
import {IN_SSR} from 'lupos.html'


export interface AsyncLiveRepeatEvents {

	/** 
	 * Fired after every time all the live data becomes fresh,
	 * and all immediate data has been replaced to real data.
	 */
	'freshly-updated': () => void
}


/** 
 * `<AsyncLiveRepeat>` dynamically renders visible portions of remote data in list format.
 * 
 * Compare with `<LiveRepeat>`, `<AsyncLiveRepeat>` renders remote data which was splitted to pages.
 */
export class AsyncLiveRepeat<T = any, E = {}> extends LiveRepeat<T | null, E & AsyncLiveRepeatEvents> {

	/** 
	 * If specified `pageSize` larger than `0`, will load each page data one by one.
	 * benefit for HTTP cache.
	 * If omit as `0`, load data by indices that only required.
	 * 
	 * E.g., set `pageSize` to `10`, need data indices `5~15`,
	 * will load page data `0~10` and `10~20`.
	 */
	pageSize: number = 0

	/** Total data count getter, required. */
	dataCountGetter!: PageDataCountGetter

	/** Page data getter to get each page of remote data items, required. */
	pageDataGetter!: PageDataGetter<T>

	/** Count of pages which will preload. */
	preloadPageCount: number = 0

	/** Page loader to load each page of data. */
	dataLoader!: PageDataLoader<T>

	/** The remote row count, or `null` until the loader supplies it. */
	private loadedCount: number | null = null

	/** The latest count request, used to ignore results from earlier reloads. */
	private countRequest: Promise<number> | null = null

	/** Returns the remote count independently of the local `data` property. */
	protected override get dataCount(): number | null {
		return this.loadedCount
	}

	/** Live data, rendering part of all the data. */
	override get liveData(): (T | null)[] {

		// Here we need to ignore tracking indices, or it will cause additional
		// enqueuing when doing custom `updateLiveData`.
		trackGet(this, 'dataLoader')
		return this.dataLoader.getImmediateData(this.startIndex, this.endIndex)
	}

	/** Apply preload page count to page loader. */
	@effect
	protected applyPreloadPageCount() {
		this.dataLoader.setPreloadPageCount(this.preloadPageCount)
	}

	/** Need to reload data after loader change.  */
	@watch('dataLoader')
	protected onDataLoaderChange() {
		this.reload()
	}

	/** Called when the repeat connects, including after a reload while detached. */
	override onConnected() {
		super.onConnected()

		if (!IN_SSR && this.loadedCount === null && !this.countRequest) {
			this.updateDataCount()
		}
	}

	/** Apply data count to renderer. */
	protected async updateDataCount() {
		let request = this.countRequest = this.dataLoader.getDataCount()

		try {
			let count = await request
			if (request === this.countRequest) {
				this.loadedCount = count
				this.renderer.requestRender()
			}
		}
		finally {
			if (request === this.countRequest) {
				this.countRequest = null
			}
		}
	}

	/** Called after rendering to replace placeholders with the requested rows. */
	protected override async onUpdated(this: AsyncLiveRepeat) {
		super.onUpdated()

		if (this.countRequest) {
			return
		}

		let loader = this.dataLoader
		if (loader.isRangeFresh(this.startIndex, this.endIndex)) {
			this.fire('freshly-updated')
		}
		else {
			let rows = await loader.getFreshData(this.startIndex, this.endIndex)
			if (rows.length && loader === this.dataLoader && this.connected) {
				this.renderer.requestRender()
			}
		}
	}

	/** 
	 * Reload all data, include data count.
	 * Scroll position will be persisted.
	 */ 
	reload() {
		this.dataLoader.clear()

		if (this.connected) {
			this.updateDataCount()
		}
		else {
			this.countRequest = null
			this.loadedCount = null
		}
	}
}
