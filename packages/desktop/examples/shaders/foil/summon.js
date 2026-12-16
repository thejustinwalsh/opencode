const AGENT = "explore"
const TITLE = "Pelagic Archive · DeepSeek specimen"
const DENY_TOOLS = [{ action: "*", resource: "*", effect: "deny" }]
const PROMPT = [
  "One DeepSeek, 499 holograms. Diagnose the bug in this complete, synthetic example and give one concrete fix in one or two short lines.",
  "Use only the example below. Do not use tools or claim to inspect or change any repository.",
  "",
  "```js",
  "// Every worker gets one tiny lantern. Three workers should get three lanterns.",
  "export function countLanterns(workers) {",
  "  let lanterns = 0;",
  "  for (let worker = 0; worker <= workers.length; worker++) lanterns++;",
  "  return lanterns;",
  "}",
  "```",
].join("\n")

function sameRoute(a, b) {
  return (
    a &&
    b &&
    a.id === b.id &&
    a.serverId === b.serverId &&
    a.directory === b.directory &&
    a.projectId === b.projectId
  )
}

function sameModel(a, b) {
  return a && a.id === b.id && a.providerID === b.providerID
}

function sameWorkspace(session, route) {
  return session?.location?.directory === route.directory && session.projectID === route.projectId
}

function ownedSession(created, route) {
  return (
    created?.id?.startsWith("ses_") &&
    created.id !== route.id &&
    !created.parentID &&
    created.title === TITLE &&
    sameWorkspace(created, route)
  )
}

function deniesAllTools(rules) {
  // Session rules are applied last in native tool discovery and authorization.
  // Only a universal deny with no other session rules proves there is no grant.
  if (!Array.isArray(rules) || rules.length !== 1) return false
  const rule = rules[0]
  return rule?.action === "*" && rule.resource === "*" && rule.effect === "deny"
}

function matchesRestrictedSession(session, job) {
  return (
    ownedSession(session, job.route) &&
    session.id === job.id &&
    session.agent === AGENT &&
    sameModel(session.model, job.model) &&
    deniesAllTools(session.permissions)
  )
}

function deepSeekModels(data) {
  return data
    .filter(
      (m) =>
        m.enabled === true &&
        (m.type ?? "chat") === "chat" &&
        m.id &&
        m.providerID &&
        /(?:^|[/\s._-])deepseek(?:$|[/\s._-])/i.test(m.id),
    )
    .map((m) => ({ id: m.id, providerID: m.providerID }))
}

function replyFrom(messages, model, promptID) {
  if (messages[0]?.type !== "idle" || messages[0].outcome !== "succeeded") {
    throw new Error("DeepSeek did not complete successfully.")
  }
  const prompt = messages.findIndex((item) => item.type === "user" && item.id === promptID)
  // Bind the reply and its completion to the delivered prompt in one history
  // snapshot. A synthetic input can wake an agent without adding a user row.
  if (prompt < 2 || messages.slice(1, prompt).some((item) => item.type !== "assistant")) {
    throw new Error("The reply could not be matched to this summon’s prompt.")
  }
  const reply = messages[1]
  if (!reply || reply.agent !== AGENT || !sameModel(reply.model, model) || reply.error) {
    throw new Error("No successful reply from the selected DeepSeek route.")
  }
  const text = reply.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim()
  if (!text) throw new Error("DeepSeek finished without a text reply.")
  return text
}

function createSummon(ctx, changed, illuminate) {
  const server = ctx.GetService("Server")
  const sessions = ctx.GetService("Sessions")
  const dialog = ctx.GetService("Dialog")
  const system = ctx.GetService("System")
  let run
  let state
  let blocked = false
  let disposed = false

  const live = () => server.IsLive()
  const routed = () => sessions.Routed()
  const current = (job) =>
    run === job && !job.stopped && !disposed && live() && sameRoute(job.route, routed())

  function show(job, status, detail) {
    if (current(job) && (state?.status !== status || state?.detail !== detail)) {
      state = { status, detail, model: job.model, accepted: job.accepted, route: job.route }
      changed.Fire()
    }
  }

  async function request(job, method, path, body, timeout = 10, missingOK = false) {
    const result = await server.RequestAsync(method, path, body, {
      server: job.route.serverId,
      directory: job.route.directory,
      timeout,
    })
    if (missingOK && result.status === 404) return undefined
    if (!result.ok) {
      const error = new Error(
        `OpenCode ${result.status ? `returned HTTP ${result.status}` : "did not answer"}.`,
      )
      error.status = result.status
      throw error
    }
    return result.json
  }

  // Remove only the session this activation created. The native delete
  // handler interrupts, settles work, and closes the inbox before removal.
  async function removeOwnedSession(job) {
    try {
      const result = await request(job, "GET", job.path, undefined, 10, true)
      if (result === undefined) return !job.createUncertain
      const found = result?.data
      if (found?.id !== job.id || !ownedSession(found, job.route)) return false
      await request(job, "DELETE", job.path, undefined, 15, true)
      return true
    } catch {
      return false
    }
  }

  function cleanup(job) {
    if (!job.path || job.creating || job.finished) return
    if (!job.cleanup) job.cleanup = removeOwnedSession(job)
    return job.cleanup
  }

  function stop(detach) {
    if (run && !run.finished && !run.stopped) {
      if (!detach) show(run, "Cancelling", "Stopping the isolated session…")
      run.stopped = true
      cleanup(run)
    }
    if (detach) state = undefined
    if (!disposed) changed.Fire()
  }

  async function choose(job) {
    show(job, "Finding DeepSeek", "Checking models available to this project. No agent started.")
    const list = await request(job, "GET", "/api/model")
    if (!current(job)) return
    if (list.location?.directory !== job.route.directory)
      throw new Error("Model catalog is for a different workspace.")
    const models = deepSeekModels(list.data)
    if (!models.length) throw new Error("No configured DeepSeek chat model is available here.")
    const label = (m) => `${m.providerID}/${m.id}`
    const picked =
      models.length === 1
        ? label(models[0])
        : await dialog.SelectAsync({
            title: "Choose one DeepSeek",
            options: models.map((m) => ({ label: label(m), value: label(m) })),
          })
    if (!current(job) || !picked) return
    const model = models.find((m) => label(m) === picked)
    if (!model) return
    if (
      !(await dialog.ConfirmAsync({
        title: "Summon one real DeepSeek?",
        body: `${label(model)}\n${job.route.directory}\n\nUse only a synthetic demo workspace. One agent will diagnose a built-in example with all tools disabled. OpenCode may still send its normal host context and instructions. Provider usage may be billed. The other 499 are foil holograms and use no tokens.`,
        confirmLabel: "Summon one",
      })) ||
      !current(job)
    )
      return
    return model
  }

  async function prepare(job) {
    job.id = `ses_${system.RandomId()}`
    job.path = `/api/session/${server.EncodeUri(job.id)}`
    job.creating = true
    let created
    try {
      created = (
        await request(job, "POST", "/api/session", {
          id: job.id,
          title: TITLE,
          agent: AGENT,
          model: job.model,
          location: { directory: job.route.directory },
          permissions: DENY_TOOLS,
        })
      ).data
    } catch (error) {
      // A lost response does not establish that creation never committed.
      job.createUncertain = !(error.status >= 400 && error.status < 500)
      throw error
    } finally {
      job.creating = false
    }
    if (!current(job)) return
    if (!matchesRestrictedSession(created, job))
      throw new Error("OpenCode did not confirm the session’s tool ban.")
    const stored = await request(job, "GET", job.path)
    if (!matchesRestrictedSession(stored?.data, job))
      throw new Error("The saved session did not verify the tool ban.")
    return job.path
  }

  async function dispatch(job, path) {
    if (!server.CanWrite()) throw new Error("The current window no longer allows sending.")
    show(job, "Requesting DeepSeek", "Sending the built-in lantern example…")
    job.prompting = true
    const receipt = await request(job, "POST", `${path}/prompt`, { text: PROMPT })
    if (!current(job)) return
    if (receipt?.data?.sessionID !== job.id || receipt.data.type !== "user" || !receipt.data.id) {
      throw new Error("OpenCode did not confirm the prompt receipt.")
    }
    job.accepted = true
    if (!job.activity)
      show(job, "Waiting for DeepSeek", "Prompt accepted. Waiting for the agent’s reply…")
    await request(
      job,
      "POST",
      `/api/experimental/session/${server.EncodeUri(job.id)}/wait`,
      undefined,
      75,
    )
    if (!current(job)) return
    const result = await request(job, "GET", `${path}/message?order=desc&limit=12`)
    if (!current(job)) return
    // The created session is visible in OpenCode; another client can send to
    // it. Check after sampling the reply so a different delivered user turn
    // cannot be mistaken for the one this activation admitted.
    const input = await request(job, "GET", `${path}/message?type=user&limit=2`)
    if (!current(job)) return
    if (input.data.length !== 1 || input.data[0].id !== receipt.data.id) {
      // Leave an already settled session alone if another client used it.
      job.finished = true
      throw new Error("The reply could not be matched to this summon’s prompt.")
    }
    const reply = replyFrom(result.data, job.model, receipt.data.id)
    job.finished = true
    show(job, "DeepSeek replied", reply)
  }

  async function settle(job) {
    job.prompting = false
    const cleaned = await cleanup(job)
    if (cleaned === false) blocked = true
    if (!disposed && sameRoute(job.route, routed())) {
      if (cleaned === false)
        state = {
          route: job.route,
          model: job.model,
          status: "Stop not confirmed",
          detail: `OpenCode did not confirm cleanup. Check the isolated session ${job.id} before summoning again.`,
        }
      else if (state && job.stopped)
        state = {
          route: job.route,
          model: job.model,
          status: "Cancelled",
          detail: "No reply displayed.",
        }
    }
    run = undefined
    if (!disposed) changed.Fire()
  }

  function availableRoute() {
    if (blocked || disposed || !live() || !server.CanWrite()) return
    const route = routed()
    if (route?.id && route.directory && route.projectId && route.serverId) return route
  }

  async function start() {
    if (run) return
    const route = availableRoute()
    if (!route) return
    const job = { route }
    run = job
    try {
      job.model = await choose(job)
      if (!current(job)) return
      if (!job.model) {
        state = undefined
        return
      }
      illuminate()
      show(
        job,
        "Preparing one agent",
        "Verifying that all tools are disabled in the isolated session.",
      )
      const path = await prepare(job)
      if (path && current(job)) await dispatch(job, path)
    } catch (error) {
      if (current(job)) show(job, "Summon failed", error.message)
    } finally {
      await settle(job)
    }
  }

  sessions.RoutedChanged.Connect(() => {
    if ((run && !sameRoute(run.route, routed())) || (state && !sameRoute(state.route, routed())))
      stop(true)
  })
  ctx.Disposing.Connect(() => {
    disposed = true
    stop(true)
  })
  server.OnEvent("session.", { server: "*" }).Connect((event) => {
    if (
      !run?.prompting ||
      !current(run) ||
      event.serverId !== run.route.serverId ||
      event.data?.sessionID !== run.id ||
      (event.directory && event.directory !== run.route.directory)
    )
      return
    if (event.type === "session.step.first-token") {
      run.accepted = true
      run.activity = true
      show(
        run,
        "DeepSeek responding",
        "OpenCode reported the first token. Waiting for the full reply…",
      )
    } else if (event.type === "session.execution.started" && !run.activity) {
      run.accepted = true
      run.activity = true
      show(run, "DeepSeek started", "The isolated session is running.")
    }
  })

  return {
    start,
    close: () => stop(true),
    cancel: () => stop(false),
    live,
    view: () => ({
      state: sameRoute(state?.route, routed()) ? state : undefined,
      busy: !!run,
      cancellable: !!run && !run.stopped && !run.finished,
      available: !!availableRoute(),
      blocked,
    }),
  }
}

module.exports = { createSummon }
