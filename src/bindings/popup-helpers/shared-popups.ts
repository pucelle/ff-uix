import {ListMap, PopupStacker} from 'ff-kit'
import type {PopupRenderer} from './popup-renderer'
import {Popup} from '../../components/popup'
import {popup} from '../popup'


/** 
 * Cache shared popup rendered by their `:popup` `key` option.
 * If many different template share same key, may cause frequently toggling and destroying.
 */
const CacheByKey: ListMap<string, PopupRenderer> = /*#__PURE__*/new ListMap()

/** Cache shared rendered that are using by popup binding. */
const CacheUsedBy: WeakMap<PopupRenderer, popup> = /*#__PURE__*/new WeakMap()

/** 
 * Cache popups that are using by popup binding,
 * For finding popup binding by <Popup> component.
 */
const PopupUsedBy: WeakMap<Popup, popup> = /*#__PURE__*/new WeakMap()


/** Find a shared popup cache by `key`. */
export function findCache(key: string): PopupRenderer | null {
	let caches = CacheByKey.get(key)
	if (!caches) {
		return null
	}

	let leaving: PopupRenderer | null = null
	let others: PopupRenderer | null = null

	for (let cache of caches) {

		// Are using and can't reuse.
		let binding = CacheUsedBy.get(cache)
		if (binding && !binding.canPopupReuse()) {
			continue
		}

		// A pending renderer has no root yet, but its next owner can cancel and reuse it.
		let popup = cache.getAs(Popup)
		if (popup && PopupStacker.hasLocked(popup.el)) {
			continue
		}

		if (binding?.opened) {
			return cache
		}
		else if (cache.disconnecting) {
			leaving = cache
		}
		else {
			others = cache
		}
	}

	return leaving ?? others
}


/** Clear a cache for reusing. */
export function reuseCache(cache: PopupRenderer) {
	let binding = CacheUsedBy.get(cache)
	if (binding) {
		clearCacheUser(cache)
		binding.hidePopup(true)
	}
}


/** Whether a reusable popup is open or still playing its leave transition. */
export function isCacheOpened(key: string): boolean {
	let cache = findCache(key)

	// The binding releases the cache as soon as the leave transition starts.
	return !!cache && (cache.disconnecting || !!CacheUsedBy.get(cache)?.opened)
}


/** Add a shared popup cache. */
export function addCache(key: string, cache: PopupRenderer) {
	CacheByKey.add(key, cache)
}


/** Set a rendered is using by a popup binding. */
export function setCacheUser(cache: PopupRenderer, binding: popup) {
	CacheUsedBy.set(cache, binding)
}

/** Get the popup binding which uses a rendered. */
export function getCacheUser(cache: PopupRenderer): popup | undefined {
	return CacheUsedBy.get(cache)
}

/** Clear a rendered usage. */
export function clearCacheUser(cache: PopupRenderer) {
	CacheUsedBy.delete(cache)
}


/** Set a <Popup> is using by a popup binding. */
export function setPopupUser(popup: Popup, binding: popup) {
	PopupUsedBy.set(popup, binding)
}

/** Get the popup binding which uses a <Popup>. */
export function getPopupUser(popup: Popup): popup | undefined {
	return PopupUsedBy.get(popup)
}

/** Clear a <Popup> usage. */
export function clearPopupUser(popup: Popup) {
	PopupUsedBy.delete(popup)
}


