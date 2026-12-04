import { useParams } from "@solidjs/router"
import { createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import { useLayout } from "@/shell/state/layout"
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"
import { useGlobal } from "@/runtime/server/runtime"
import { base64Encode } from "@opencode/util/encode"
import { ServerConnection } from "@/runtime/server/registry"
import { tabKey, useTabs, type SessionTab } from "@/shell/tabs/tabs"

const useSessionKey = () => {
  const params = useParams()
  const sdk = useWorkspaceLocation()
  const serverSDK = useServerSDK()
  const scope = createMemo(() => serverSDK.scope)
  const directory = createMemo(() => base64Encode(sdk().directory))
  const workspaceKey = createMemo(() => SessionStateKey.from(scope(), SessionRouteKey.fromRoute(directory())))
  const sessionKey = createMemo(() => SessionStateKey.from(scope(), SessionRouteKey.fromRoute(directory(), params.id)))

  return { params, sessionKey, workspaceKey }
}

// Inbox sessions do not have shell tabs, so their side-region state is shared by the layout hooks that render the
// session and its header toggle instead of being stored in the shell tab registry.
const [routeRegions, setRouteRegions] = createStore<Record<string, { sideOpened?: boolean }>>({})

export const useSessionLayout = () => {
  const layout = useLayout()
  const tabs = useTabs()
  const { params, sessionKey, workspaceKey } = useSessionKey()
  const serverSDK = useServerSDK()
  const global = useGlobal()
  const location = useWorkspaceLocation()

  const routeTab = createMemo<SessionTab | undefined>(() => {
    if (!params.id) return

    return {
      type: "session",
      server: ServerConnection.key(serverSDK.server),
      sessionId: params.id,
    }
  })

  const currentTab = createMemo<SessionTab | undefined>(() => {
    if (!params.id) return

    const server = ServerConnection.key(serverSDK.server)
    const direct = tabs.sessionTab(server, params.id)

    if (direct?.type === "session") return direct

    // Child routes can be represented by their root tab, which keeps one panel strip for the family.
    const context = global.serverCtx(server)
    const parentID = context?.data.session.get(params.id)?.parentID
    const ancestor = parentID ? context?.data.session.root(params.id) : undefined

    const parentTab = ancestor
      ? tabs.sessionTab(server, ancestor)
      : parentID
        ? tabs.sessionTab(server, parentID)
        : undefined

    return parentTab?.type === "session" ? parentTab : undefined
  })

  const routeRegionKey = createMemo(() => {
    const tab = routeTab()

    return tab && tabKey(tab)
  })

  const sideOpened = () => {
    const tab = currentTab()
    const key = routeRegionKey()

    return tab ? tabs.region(tab, "side") : key ? (routeRegions[key]?.sideOpened ?? false) : false
  }

  const setSideOpened = (opened: boolean) => {
    const tab = currentTab()
    const key = routeRegionKey()

    if (tab) {
      tabs.setRegion(tab, "side", opened)

      return
    }

    if (!key) return
    if (routeRegions[key]) setRouteRegions(key, "sideOpened", opened)
    else setRouteRegions(key, { sideOpened: opened })
  }

  const panelKey = createMemo(() => {
    const tab = currentTab()
    const sessionID = tab?.type === "session" ? tab.sessionId : params.id

    return SessionStateKey.from(
      serverSDK.scope,
      SessionRouteKey.fromRoute(base64Encode(location().directory), sessionID),
    )
  })

  const regions = {
    sideOpened,
    setSideOpened,
    // The bottom pane shows whenever it holds tabs until the user hides it.
    bottomOpened: () => tabs.region(currentTab(), "bottom", true),
    setBottomOpened: (opened: boolean) => tabs.setRegion(currentTab(), "bottom", opened),
    sessionWidth: () => tabs.regionSize(currentTab(), "sessionWidth"),
    setSessionWidth: (width: number) => tabs.setRegionSize(currentTab(), "sessionWidth", width),
    bottomHeight: () => tabs.regionSize(currentTab(), "bottomHeight"),
    setBottomHeight: (height: number) => tabs.setRegionSize(currentTab(), "bottomHeight", height),
    splitRatio: () => tabs.regionSize(currentTab(), "splitRatio"),
    setSplitRatio: (ratio: number) => tabs.setRegionSize(currentTab(), "splitRatio", ratio),
  }

  return {
    params,
    sessionKey,
    workspaceKey,
    tabKey: createMemo(() => {
      const tab = currentTab()

      return tab && tabKey(tab)
    }),
    // A child session shows its root session's panels, so both keep one strip.
    tabs: createMemo(() => layout.tabs(panelKey)),
    view: createMemo(() => layout.view(sessionKey, regions)),
  }
}
