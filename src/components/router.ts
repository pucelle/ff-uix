import {Component, html, IN_SSR, RenderResult} from 'lupos.html'
import {computed, DOMEvents, UnObserved} from 'lupos'
import {getPathMatcher} from './router-helpers/path-match'
import {Popup} from './popup'
import {PathMatcher} from './router-helpers/path-matcher'
import {HrefParsed, HrefParser, PrefixedPath} from './router-helpers/path-parser'
import {ListUtils} from 'ff-kit'


export interface RouterEvents {

	/** After push or replace current state, note updating are not completed right now. */
	'change': (type: RouterChangeType, newState: RouterHistoryState, oldState: RouterHistoryState | null) => void
}

/** Current history state. */
export interface RouterHistoryState extends HrefParsed {

	/** An unique auto increment id. */
	index: number
}


/** Whether router has redirected or replaced. */
export type RouterChangeType = 'redirect' | 'goto'

/** To handle each route. */
export type RouteHandler = (params: Record<string | number, string>) => RenderResult

/** Routes list or object. */
export type Routes = Record<string, RouteHandler>

/** To handle each redirection. */
export type RouteRedirect = string | ((params: Record<string | number, string>) => string)

/** To handle redirection. */
export type RouteRedirects = Record<string, RouteRedirect>

/** Calls it when router change. */
type RouterChangeHandler = (type: RouterChangeType, newState: RouterHistoryState, oldState: RouterHistoryState | null) => void

/** Each router after normalized. */
type NormalizedRoute = {readonly matcher: PathMatcher, readonly handler: RouteHandler}

/** Each redirect after normalized. */
type NormalizedRedirect = {readonly matcher: PathMatcher, readonly redirect: RouteRedirect}


/** 
 * `<Router>` serves as the top-level container for all routable content,
 * rendering things based on the current path.
 * 
 * You may handle each route manually:
 *
 * ```ts
 *   this.route('/user:id', ({id}) => {
 *     return html`User Id: ${id}`
 *   })
 * 
 * 	 this.route('/user:id{\\w+}', ({id}) => {
 *     return html`User Id: ${id}`
 *   })
 * 
 *   this.route('/users*', ({0: user}) => {
 *     return html`User Id: ${id}`
 *   })
 * ```
 * 
 * Or defines routes if you want to interpolate
 * links and do custom redirecting.
 */
export class Router<E = {}> extends Component<RouterEvents & E> {

	/** Current router. */
	static current: Router | null = null

	/** `Router.fromClosest` can locate original component when within popup content. */
	static override fromClosest<C extends {new(...args: any): any}>(this: C, element: Element, searchDepth: number = 50): InstanceType<C> | null {
		let parent: Element | null = element
		let depth = 0

		while (parent) {
			let com = Component.from(parent) as Component

			if (com && com instanceof Router) {
				return com as InstanceType<C>
			}
			else if (com && com instanceof Popup) {
				parent = com.getTriggerElement()
			}
			else {
				parent = parent.parentElement
			}

			if (depth >= searchDepth) {
				break
			}

			depth++
		}

		return null
	}

	/** Match a path with a target route path, and get match parameters. */
	static match(path: string, routePath: string): Record<string | number, string> | null {
		let matcher = getPathMatcher(routePath)
		return matcher.match(path)
	}

	/** Test whether a path match specified route path. */
	static test(path: string, routePath: string): boolean {
		let matcher = getPathMatcher(routePath)
		return matcher.test(path)
	}


	static changeHandlers: {handler: RouterChangeHandler, scope: any}[] = []

	/** 
	 * Bind a handler to call it after router state change.
	 * It be used before any router instance initialized.
	 * Note it doesn't fire initial state.
	 */
	static onChange(handler: RouterChangeHandler, scope: any = null) {
		this.changeHandlers.push({handler, scope})
	}

	/** Unbind router state change event. */
	static offChange(handler: RouterChangeHandler, scope: any = null) {
		ListUtils.removeWhere(this.changeHandlers, item => item.handler === handler && item.scope === scope)
	}

	static fireChange(type: RouterChangeType, newState: RouterHistoryState, oldState: RouterHistoryState | null) {
		for (let item of this.changeHandlers) {
			item.handler.call(item.scope, type, newState, oldState)
		}
	}


	/** 
	 * Whether cache content rendering, and quickly restore after navigate back.
	 * Default value is `false`.
	 */
	cache: boolean = true

	/** Prefix separated from uri path. */
	prefix: string = ''

	/** 
	 * Current path, unprefixed, no hash.
	 * If work as a sub router, it accepts rest path of outer router processed.
	 * If `path` is not get initialized, it will be initialized by pathname part of current uri.
	 */
	path: string = ''

	/** 
	 * Current router search part.
	 * Must start with `?` if provided.
	 */
	search: string = ''

	/** 
	 * If can render popup content, it's the popup path to match popup routes.
	 * Note `#` get excluded.
	 */
	hash: string = ''

	/**
	 * The hash that used to control page tab.
	 * If a popup hash replaced current hash, this will persist still.
	 * Note `#` get excluded.
	 */
	pageHash: string = ''

	/** 
	 * If in hash mode, will apply hash instead of applying pathname.
	 * Use this if there is only a single page.
	 */
	hashMode: boolean = false

	/** 
	 * If specified, will do rendering by route match result.
	 * You may define a `*` path of route to capture 404 and prevent redirecting.
	 * You may leave it and choose to override `render`.
	 */
	routes: Routes | null = null

	/** 
	 * If specified, will match hash and render popup contents after normal contents.
	 * You may leave it and choose to override `renderPopup`.
	 */
	popupRoutes: Routes | null = null

	/** 
	 * If specified, will interpolate links and do custom redirecting.
	 * Then to match routers.
	 * Work with `routes`, but not work with `popupRoutes`.
	 * Note it ignores `prefix`.
	 */
	redirects: RouteRedirects | null = null

	/** Current history state. */
	state: RouterHistoryState | null = null

	/** To indicate latest state index. */
	protected latestStateIndex: number = 0

	/** 
	 * Use it to parse uri path to prefix and a path and.
	 * Note `path` parameter should have no `#hash` on the tail.
	 * If it returns null, means we should reload whole page.
	 */
	protected parsePath(path: string): PrefixedPath | null {
		return {prefix: '', path: path}
	}

	/** 
	 * Use it to parse uri path to prefix and a path and.
	 * Note `path` parameter should have no `#hash` on the tail.
	 * If it returns null, means we should reload whole page.
	 */
	@computed
	protected get hrefParser(): HrefParser {
		return new HrefParser(this.parsePath.bind(this))
	}

	@computed
	protected get normalizedRoutes(): Readonly<NormalizedRoute[]> {
		if (!this.routes) {
			return []
		}

		return this.normalizeAnyRoutes(this.routes)
	}

	@computed
	protected get normalizedPopupRoutes(): Readonly<NormalizedRoute[]> {
		if (!this.popupRoutes) {
			return []
		}

		return this.normalizeAnyRoutes(this.popupRoutes)
	}

	protected normalizeAnyRoutes(routes: Routes): NormalizedRoute[] {
		if (!routes) {
			return []
		}

		return Object.entries(routes).map(([path, handler]) => {
			return {
				matcher: getPathMatcher(path),
				handler: handler,
			}
		})
	}

	@computed
	protected get normalizedRedirects(): NormalizedRedirect[] {
		if (!this.redirects) {
			return []
		}

		return Object.entries(this.redirects).map(([path, redirect]) => {
			return {
				matcher: getPathMatcher(path),
				redirect,
			}
		})
	}

	protected override onConnected() {
		Router.current = this
		super.onConnected()

		let href: string

		if (this.path) {
			href = this.hrefParser.buildPrefixed({path: this.path, prefix: this.prefix, search: '', hash: this.hash})
		}
		else {
			href = location.pathname + location.search + location.hash
		}

		let parsed = this.hrefParser.parsePrefixed(href)
		if (!parsed) {
			throw new Error(`Unable to parse href '${href}'`)
		}

		this.prefix = parsed.prefix
		this.redirectTo(this.hrefParser.buildUnprefixed(parsed))

		DOMEvents.on(window, 'popstate', this.onWindowPopState, this)
		DOMEvents.on(window, 'hashchange', this.onWindowHashChange, this)

		if (this.routes) {
			DOMEvents.on(document.body, 'click', this.handleLinkClick, this)
		}
	}

	protected override onWillDisconnect() {
		super.onWillDisconnect()

		DOMEvents.off(window, 'popstate', this.onWindowPopState, this)
		DOMEvents.off(window, 'hashchange', this.onWindowHashChange, this)

		if (this.routes) {
			DOMEvents.off(document.body, 'click', this.handleLinkClick, this)
		}

		if (Router.current === this) {
			Router.current = null
		}
	}

	protected handleLinkClick(e: MouseEvent) {
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
			return
		}

		let anchor = (e.target as Element).closest('a')
		if (!anchor || anchor.hasAttribute('download')) {
			return
		}

		let target = anchor.getAttribute('target')
		if (target && target !== '_self') {
			return
		}

		let href = anchor.getAttribute('href')
		if (!href || !(href.startsWith('/') || href.startsWith('#'))) {
			return
		}
		
		let match = this.matchRouter(href)
		if (match) {
			e.preventDefault()
			this.goto(match.href, match.prefix)
		}
	}

	protected onWindowPopState(e: PopStateEvent) {
		if (!e.state) {
			return
		}

		this.acceptState(e.state, true)
	}

	protected onWindowHashChange() {
		let hash = location.hash.replace(/^#/, '')

		if (this.hashMode) {
			let path = hash || '/'
			this.redirectTo(path)
		}
		else {
			this.redirectTo('#' + hash)
		}
	}

	/** Match existing router to get href and prefix. */
	protected matchRouter(href: string) :{
		href: string
		prefix: string
	} | null {
		let parsed = this.hrefParser.parsePrefixed(href)
		if (!parsed) {
			return null
		}

		let routes = this.normalizedRoutes
		let routeMatch = parsed.path === '' || routes.find(r => r.matcher.test(parsed.path))
		let prefix = parsed.path === '' ? this.prefix : parsed.prefix

		if (routeMatch) {
			return {
				href: this.hrefParser.buildUnprefixed(parsed),
				prefix,
			}
		}
		else {
			return null
		}
	}

	/** 
	 * Simulate clicking link, target to self.
	 * It either navigate to target href by current routing,
	 * or reset `location.href` to it.
	 * The href is the full href includes prefix.
	 */
	clickLink(href: string, isRedirection: boolean = false) {
		let match = this.matchRouter(href)
		if (match) {
			this.navigateTo(match.href, match.prefix, isRedirection)
		}
		else {
			location.href = href
		}
	}

	/** 
	 * Goto a new path and update render result, add a history state.
	 * Note `goto` href parameter ignores prefix, and may include hash `#xxx`.
	 */
	goto(href: string, prefix?: string): boolean {
		return this.navigateTo(href, prefix, false)
	}

	/** 
	 * Redirect to a new path and update render result, replace current history state.
	 * Note `redirectTo` href parameter ignores prefix, and may include hash `#xxx`.
	 */
	redirectTo(href: string, prefix?: string): boolean {
		
		// When doing SSR and redirected, attach search part.
		if (IN_SSR && this.search && !href.includes('?')) {
			href += this.search
		}

		return this.navigateTo(href, prefix, true)
	}

	/** `isRedirection` determines redirect or go to a href. */
	navigateTo(this: UnObserved<Router>, href: string, prefix: string = this.prefix, isRedirection: boolean): boolean {
		let parsed = this.hrefParser.parseUnprefixed(href)
		let state: RouterHistoryState
		let newIndex = (this.state?.index ?? 0) + (isRedirection ? 0 : 1)

		if (parsed.path === '') {
			if (prefix === this.prefix
				&& parsed.hash === this.hash
			) {
				return false
			}

			state = {
				path: this.path,
				search: this.search,
				hash: parsed.hash,
				prefix,
				index: newIndex,
			}
		}
		else {
			if (prefix === this.prefix
				&& parsed.path === this.path
				&& parsed.search === this.search
				&& parsed.hash === this.hash
			) {
				return false
			}

			let redirectedTo = this.handleRedirect(parsed.path)
			if (redirectedTo) {
				parsed.path = redirectedTo
			}
			
			state = {
				...parsed,
				prefix,
				index: newIndex,
			}
		}

		this.acceptState(state, isRedirection)
		return true
	}

	protected handleRedirect(path: string): string | null {
		for (let {matcher, redirect} of this.normalizedRedirects) {
			if (matcher.test(path)) {
				if (typeof redirect === 'string') {
					return redirect
				}
				else {
					return redirect(matcher.match(path)!)
				}
			}
		}

		return null
	}

	protected acceptState(this: Router, state: RouterHistoryState, isRedirecting: boolean) {
		let oldState = this.state
		let uri = this.buildHistoryURI(state)

		this.prefix = state.prefix
		this.path = state.path
		this.search = state.search
		this.hash = state.hash

		let bePopupHash = !!state.hash
			&& this.normalizedPopupRoutes.find(r => r.matcher.test(state.hash))

		// When not a popup hash, cache it for further restore.
		if (!bePopupHash) {
			this.pageHash = state.hash
		}

		// To a different path, old page hash stale, reset cached page hash.
		else if (oldState?.path !== state.path
			|| oldState.prefix !== state.prefix
			|| oldState.search !== state.search
		) {
			this.pageHash = ''
		}

		this.state = state

		if (isRedirecting) {
			history.replaceState(state, '', uri)
		}
		else {
			history.pushState(state, '', uri)
			this.latestStateIndex = state.index
		}

		// SSR env location is not mutable.
		if (IN_SSR) {
			window.location = new URL(uri, location.href) as any
		}

		this.onRouterChange(isRedirecting ? 'redirect' : 'goto', this.state, oldState)
	}

	protected buildHistoryURI(state: RouterHistoryState) {
		let uri = this.hrefParser.buildPrefixed(state)

		if (this.hashMode) {
			uri = '#' + uri
		}

		return uri
	}

	protected onRouterChange(this: Router, type: RouterChangeType, newState: RouterHistoryState, oldState: RouterHistoryState | null) {
		this.fire('change', type, newState, oldState)

		if (oldState) {
			Router.fireChange(type, newState, oldState)
		}
	}

	/** Check whether can go back. */
	canGoBack() {
		return this.state && this.state.index > 0
	}

	/** Check whether can go back. */
	canGoForward() {
		return this.state && this.state.index < this.latestStateIndex
	}

	/** Test whether current path match specified route path. */
	test(routePath: string): boolean {
		let matcher = getPathMatcher(routePath)
		return matcher.test(this.path)
	}

	/** Test whether current path match specified popup route path. */
	testPopup(popupRoutePath: string): boolean {
		let matcher = getPathMatcher(popupRoutePath)
		return matcher.test(this.hash)
	}

	/** 
	 * Render content if route path match.
	 * `renderFn` receives:
	 *  - `{id: '12345'}` for router paths like `/user/:id`,
	 *  - `{0: '12345'}` for router wild match like `/user/*`,
	 *  - `{0: '12345'}` for router regexps like `/\/user\/(\d+)/`,
	 *  - `{id: '12345'}` for router regexps like `/\/user\/(?<id>\d+)/`.
	 */
	route(routePath: string, renderFn: RouteHandler): RenderResult {
		let matcher = getPathMatcher(routePath)
		let params = matcher.match(this.path)!

		return renderFn(params)
	}

	/** 
	 * Render content if route path match.
	 * `renderFn` receives:
	 *  - `{id: '12345'}` for router paths like `user=:id`,
	 *  - `{0: '12345'}` for router wild match like `user=*`,
	 *  - `{0: '12345'}` for router regexps like `/user=(\d+)/`,
	 *  - `{id: '12345'}` for router regexps like `/user=(?<id>\d+)/`.
	 */
	routePopup(popupRoutePath: string, renderFn: RouteHandler): RenderResult {
		let matcher = getPathMatcher(popupRoutePath)
		let params = matcher.match(this.hash)!

		return renderFn(params)
	}

	protected override render(): RenderResult {
		return html`
			${this.renderRoutes()}
			${this.renderPopupRoutes()}
		`
	}

	protected renderRoutes(): RenderResult {
		if (!this.routes) {
			return null
		}

		let route = this.normalizedRoutes.find(r => r.matcher.test(this.path))
		if (!route) {
			return null
		}

		let params = route.matcher.match(this.path)!

		if (this.cache) {
			return html`
				<lu:keyed ${route.matcher.identifier} cache>
					${route.handler(params)}
				</lu:keyed>
			`
		}
		else {
			return route.handler(params)
		}
	}

	protected renderPopupRoutes(): RenderResult {
		if (!this.popupRoutes) {
			return null
		}

		if (!this.hash) {
			return null
		}

		let route = this.normalizedPopupRoutes.find(r => r.matcher.test(this.hash))
		if (!route) {
			return null
		}

		let params = route.matcher.match(this.hash)!

		if (this.cache) {
			return html`
				<lu:keyed ${route.matcher.identifier} cache>
					${route.handler(params)}
				</lu:keyed>
			`
		}
		else {
			return route.handler(params)
		}
	}
}
