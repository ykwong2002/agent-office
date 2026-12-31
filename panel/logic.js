// Agent Office: the decisions, with no drawing in them, so they can be unit-tested.
// Loaded as a plain script by the panel (global `OfficeLogic`) and with `require` by the tests.
;(function (root) {
  'use strict'

  // One look per agent type: shirt colour and a 5-row chest mark ('L' = a lit pixel). The marks
  // are small hints, not the real logos. Types without an entry get a colour picked from their
  // name and the first letter of the name as the mark.
  var AGENT_STYLES = {
    claude: { shirt: '#d97757', ink: '#fff1e0', mark: ['..L..', 'L.L.L', '.LLL.', 'L.L.L', '..L..'] },
    trae: { shirt: '#2fb573', mark: ['LLLLLL', 'L....L', 'L.LL.L', 'L....L', 'LLLLLL'] },
    codex: { shirt: '#5b8def', mark: ['.LLL.', 'L...L', 'L...L', 'L...L', '.LLL.'] },
    gemini: { shirt: '#8e6bd8', mark: ['..L..', '.LLL.', 'LLLLL', '.LLL.', '..L..'] },
    cursor: { shirt: '#3aa7b8', mark: ['L....', 'LLL..', 'LLLLL', 'LLL..', 'L....'] },
    copilot: { shirt: '#6e7681', mark: ['LL.LL', 'LL.LL', '.....', 'L...L', '.LLL.'] },
    opencode: { shirt: '#c9a227' },
    'qwen-code': { shirt: '#7c5cff' },
    kimi: { shirt: '#1f8a70' },
    droid: { shirt: '#e2703a' },
    grok: { shirt: '#4a4a55' },
    devin: { shirt: '#2f6fed' },
    kiro: { shirt: '#9046cf' },
    antigravity: { shirt: '#d1495b' },
  }
  var KNOWN_KINDS = Object.keys(AGENT_STYLES)
  var FALLBACK_SHIRTS = ['#c7577a', '#6c8f3d', '#b06a2c', '#4f77b3', '#8a5fb0', '#3f9c93', '#a35d8f', '#5f7d2e']
  var LETTERS = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
    K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '010101101101010',
    P: '110101110100100', Q: '010101101111011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
    U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
    Z: '111001010100111',
  }
  function letterMark(ch) {
    var bits = LETTERS[String(ch || '').toUpperCase()]
    if (!bits) return null
    var rows = []
    for (var r = 0; r < 5; r++) rows.push(bits.slice(r * 3, r * 3 + 3).replace(/1/g, 'L').replace(/0/g, '.'))
    return rows
  }

  // A stable, always non-negative number from a string. Callers pick list entries with it, so
  // they must use `>>>` (not `>>`) when shifting, or a large value turns negative.
  function hash(s) {
    var h = 0
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
    return h
  }
  function pick(list, h, shift) {
    return list[(h >>> (shift || 0)) % list.length]
  }

  function kindOf(a) {
    var k = (a.kind || '').toLowerCase()
    if (!k) {
      var t = (a.title || '').toLowerCase()
      for (var i = 0; i < KNOWN_KINDS.length; i++) if (t.indexOf(KNOWN_KINDS[i]) >= 0) k = KNOWN_KINDS[i]
    }
    return k
  }
  // { kind, shirt, ink, mark } for an agent. Same type, same look, in every office.
  function styleOf(a) {
    var k = kindOf(a)
    var st = AGENT_STYLES[k] || {}
    return {
      kind: k,
      shirt: st.shirt || (k ? pick(FALLBACK_SHIRTS, hash(k), 0) : pick(FALLBACK_SHIRTS, hash(a.key || ''), 0)),
      ink: st.ink || '#ffffff',
      mark: st.mark || letterMark(k.charAt(0)),
    }
  }
  function modelName(a) {
    var k = kindOf(a)
    return k ? k.charAt(0).toUpperCase() + k.slice(1) : 'Unknown model'
  }

  function needsYou(a) {
    return a.state === 'blocked' || a.state === 'waiting'
  }

  // The host says that an agent was handed a task, but not always by whom. The coordinator is
  // inferred: an agent of the same workspace with no task of its own, preferring one that is
  // still active, then a different model, then the one whose state changed closest in time.
  // A host that does know sets `bossKey` on the worker and that wins.
  function pickBoss(w, bosses, now) {
    if (w.bossKey) {
      for (var i = 0; i < bosses.length; i++) if (bosses[i].key === w.bossKey) return bosses[i]
    }
    if (!bosses.length) return null
    var pool = bosses.filter(function (b) {
      return b.state !== 'done' || now - b.since < 30 * 60 * 1000
    })
    if (!pool.length) pool = bosses
    var other = pool.filter(function (b) {
      return kindOf(b) !== kindOf(w)
    })
    if (other.length) pool = other
    pool = pool.slice().sort(function (p, q) {
      return Math.abs(p.since - w.since) - Math.abs(q.since - w.since)
    })
    w.bossKey = pool[0].key
    return pool[0]
  }

  // Works out who works with whom and gives every agent a desk number.
  // Returns { links: [{ boss, workers }], groups: [{ name, row0 }] }.
  // Each project gets its own block of desks. Inside it each team gathers at one desk (see
  // below); everyone else fills the desks after. A worker has `side` set, everyone else null.
  function layout(agents, focusedProject, cols, now) {
    now = now || Date.now()
    var local = agents.filter(function (a) {
      return !a.remote
    })
    var allBosses = local.filter(function (a) {
      return !a.task
    })
    var links = []
    local.forEach(function (w) {
      if (!w.task) return
      var boss = pickBoss(
        w,
        allBosses.filter(function (b) {
          return b.ws === w.ws
        }),
        now
      )
      if (!boss) return
      var t = links.filter(function (l) {
        return l.boss === boss
      })[0]
      if (!t) {
        t = { boss: boss, workers: [] }
        links.push(t)
      }
      t.workers.push(w)
    })

    var d = 0
    var placed = {}
    agents.forEach(function (a) {
      a.side = null
      a.tagLine = 0
    })
    var names = []
    agents.forEach(function (a) {
      if (names.indexOf(a.project || '') < 0) names.push(a.project || '')
    })
    names.sort(function (p, q) {
      return (q === focusedProject) - (p === focusedProject) || p.localeCompare(q)
    })
    var groups = []
    function pad() {
      if (d % cols) d += cols - (d % cols)
    }
    names.forEach(function (name) {
      pad()
      groups.push({ name: name, row0: d / cols })
      // A team gathers at the coordinator's desk: the coordinator sits, the workers stand at
      // its two sides. A third and fourth worker stand at the next desk, and so on.
      links.forEach(function (t) {
        if ((t.boss.project || '') !== name) return
        t.boss.desk = d++
        placed[t.boss.key] = true
        t.workers.forEach(function (m, i) {
          if (i >= 2 && i % 2 === 0) d++
          m.desk = i < 2 ? t.boss.desk : d - 1
          m.side = i % 2 // 0 = right of the desk, 1 = left
          m.tagLine = i < 2 ? i + 1 : i % 2
          placed[m.key] = true
        })
      })
      agents.forEach(function (a) {
        if ((a.project || '') === name && !placed[a.key]) {
          a.desk = d++
          placed[a.key] = true
        }
      })
    })
    return { links: links, groups: groups }
  }

  function linkOf(links, a) {
    for (var i = 0; i < links.length; i++) {
      if (links[i].boss === a || links[i].workers.indexOf(a) >= 0) return links[i]
    }
    return null
  }
  // A coordinator whose worker is still busy stays at its desk: it is waiting on that worker.
  function busyWorkers(links, a) {
    var l = linkOf(links, a)
    if (!l || l.boss !== a) return []
    return l.workers.filter(function (w) {
      return w.state !== 'done'
    })
  }
  function onBreak(links, a) {
    return a.state === 'done' && !busyWorkers(links, a).length
  }
  // Order of the list under the office: who needs you first.
  function rank(links, a) {
    if (needsYou(a)) return 0
    if (toRead(a) && !busyWorkers(links, a).length) return 1
    if (a.state === 'working') return 2
    if (busyWorkers(links, a).length) return 3
    return 4
  }
  function counts(links, agents) {
    var c = { needs: 0, working: 0, idle: 0, unread: 0 }
    agents.forEach(function (a) {
      if (needsYou(a)) c.needs++
      else if (a.state === 'working' || busyWorkers(links, a).length) c.working++
      else if (toRead(a)) c.unread++
      else c.idle++
    })
    return c
  }
  // Finished, and you have not looked at the result yet.
  function toRead(a) {
    return !!a.unread && a.state === 'done'
  }
  // Working for a long time without stopping: worth a look.
  function longRun(a, minutes, now) {
    return a.state === 'working' && (now || Date.now()) - (a.runSince || a.since) > minutes * 60000
  }
  // Orca marks a whole workspace as unread, not one agent: the agent that finished last gets the mark.
  function latestDone(rows) {
    var best = null
    rows.forEach(function (r) {
      if (r.state === 'done' && (!best || (r.stateStartedAt || 0) > (best.stateStartedAt || 0))) best = r
    })
    return best
  }
  // How full the agent's context is, 0 to 1, or null when the size of its window is not known.
  function contextShare(a) {
    if (!a.context || !a.contextMax) return null
    return Math.min(1, a.context / a.contextMax)
  }
  // Tokens of the sessions used since `since` (whole sessions, not only the part after it).
  function tokensSince(sessions, since) {
    var out = { sessions: 0, tokens: 0 }
    for (var id in sessions) {
      var x = sessions[id]
      if (x && x.updated >= since) {
        out.sessions++
        out.tokens += x.tokens || 0
      }
    }
    return out
  }

  // The lowest break-room place nobody holds.
  function freeSpot(agents) {
    var used = {}
    agents.forEach(function (a) {
      if (a.spot >= 0) used[a.spot] = true
    })
    var s = 0
    while (used[s]) s++
    return s
  }

  // People walk along the centre aisle and through the doorways, not through desks and walls.
  // geom: { y0: top of the lower rooms, aisleX, splitX: wall between the two lower rooms,
  //         doorLeft, doorRight }
  function planPath(from, to, geom) {
    var hall = geom.y0 - 26
    var low = geom.y0 + 28
    var pts = []
    var fromLow = from.y > geom.y0 - 12
    var toLow = to.y > geom.y0 - 12
    function door(x) {
      return x < geom.splitX ? geom.doorLeft : geom.doorRight
    }
    if (!fromLow && !toLow) {
      pts.push({ x: geom.aisleX, y: from.y }, { x: geom.aisleX, y: to.y })
    } else if (!fromLow && toLow) {
      pts.push({ x: geom.aisleX, y: from.y }, { x: geom.aisleX, y: hall }, { x: door(to.x), y: hall }, { x: door(to.x), y: low }, { x: to.x, y: low })
    } else if (fromLow && !toLow) {
      pts.push({ x: from.x, y: low }, { x: door(from.x), y: low }, { x: door(from.x), y: hall }, { x: geom.aisleX, y: hall }, { x: geom.aisleX, y: to.y })
    } else if (from.x < geom.splitX !== to.x < geom.splitX) {
      pts.push({ x: from.x, y: geom.y0 + 48 }, { x: to.x, y: geom.y0 + 48 })
    }
    pts.push({ x: to.x, y: to.y })
    return pts
  }

  function ago(ms, now) {
    var s = Math.max(0, Math.floor(((now || Date.now()) - ms) / 1000))
    if (s < 60) return s + 's'
    if (s < 3600) return Math.floor(s / 60) + 'm'
    return Math.floor(s / 3600) + 'h ' + (Math.floor(s / 60) % 60) + 'm'
  }
  function compact(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
    if (n >= 1e3) return Math.round(n / 1e3) + 'k'
    return String(n)
  }

  var api = {
    KNOWN_KINDS: KNOWN_KINDS,
    AGENT_STYLES: AGENT_STYLES,
    styleOf: styleOf,
    letterMark: letterMark,
    hash: hash,
    pick: pick,
    kindOf: kindOf,
    modelName: modelName,
    needsYou: needsYou,
    pickBoss: pickBoss,
    layout: layout,
    linkOf: linkOf,
    busyWorkers: busyWorkers,
    onBreak: onBreak,
    rank: rank,
    counts: counts,
    toRead: toRead,
    longRun: longRun,
    latestDone: latestDone,
    contextShare: contextShare,
    tokensSince: tokensSince,
    freeSpot: freeSpot,
    planPath: planPath,
    ago: ago,
    compact: compact,
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OfficeLogic = api
})(typeof self !== 'undefined' ? self : this)
