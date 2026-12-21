#!/usr/bin/env node
'use strict';

/**
 * 佳石智空中控平台只读冲突检测。
 * 仅调用 /api/broadcast/list 与 /api/section/list，不创建、不修改、不删除、不启动任何任务。
 *
 * Token: BELL_TOKEN 环境变量，或 --token-stdin。
 * 不要把 token 放进命令行参数或输出。
 */

const https = require('node:https');
const fs = require('node:fs');

const HOST = process.env.BELL_HOST || '192.168.200.252';
const PORT = Number(process.env.BELL_PORT || 443);
const PROPOSAL_SCENE_ID = '__proposal__';

function usage() {
  console.log(`用法:
  node check-conflicts.cjs --date 2026-12-14 [选项]

必填:
  --date <YYYY-MM-DD[,YYYY-MM-DD]>   查询日期，可逗号分隔或重复；提案预检时可省略，从提案日期推导

选项:
  --scene <id|名称[,名称]>           只把指定场景的子任务作为候选（对手仍为全部任务）
  --proposal <file.json>             新建前预检：把提案任务作为候选，与现有全部任务比较；不写平台
  --from <HH:MM>                     只保留开始时间不早于该时刻的候选
  --to <HH:MM>                       只保留开始时间不晚于该时刻的候选
  --include-control                  把 control 类型任务纳入比较
  --risks-only                       只看同优先级/可能被对方覆盖的冲突（隐藏已由高优先级覆盖的项）
  --list-scenes                      列出场景后退出
  --json                             输出 JSON
  --max <N>                          明细最大条数，默认 200
  --fail-on-conflict                 有冲突时退出码为 1
  --token-stdin                      从标准输入读取 token
  -h, --help                         显示帮助

环境变量:
  BELL_HOST   默认 192.168.200.252
  BELL_PORT   默认 443
  BELL_TOKEN  登录 token（也可用 --token-stdin）

示例:
  BELL_TOKEN=... node check-conflicts.cjs --date 2026-12-14 --scene 高二月考202612月
  BELL_TOKEN=... node check-conflicts.cjs --date 2026-12-14 --proposal proposal.json
  node check-conflicts.cjs --date 2026-12-14 --from 17:00 --to 23:59
`);
}

function fail(message) {
  console.error('错误: ' + message);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    dates: [],
    scenes: [],
    proposalPath: null,
    from: null,
    to: null,
    includeControl: false,
    risksOnly: false,
    listScenes: false,
    json: false,
    max: 200,
    failOnConflict: false,
    tokenStdin: false,
    help: false
  };

  const need = (i, name) => {
    if (i + 1 >= argv.length) fail(name + ' 缺少参数');
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--date') {
      const v = need(i, a); i++;
      v.split(',').map(s => s.trim()).filter(Boolean).forEach(d => opts.dates.push(d));
    } else if (a === '--scene') {
      const v = need(i, a); i++;
      v.split(',').map(s => s.trim()).filter(Boolean).forEach(s => opts.scenes.push(s));
    } else if (a === '--proposal') { opts.proposalPath = need(i, a); i++; }
    else if (a === '--from') { opts.from = need(i, a); i++; }
    else if (a === '--to') { opts.to = need(i, a); i++; }
    else if (a === '--include-control') opts.includeControl = true;
    else if (a === '--risks-only') opts.risksOnly = true;
    else if (a === '--list-scenes') opts.listScenes = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--max') { opts.max = Number(need(i, a)); i++; }
    else if (a === '--fail-on-conflict') opts.failOnConflict = true;
    else if (a === '--token-stdin') opts.tokenStdin = true;
    else fail('未知参数 ' + a + '（用 --help 查看用法）');
  }

  if (opts.help) return opts;
  if (opts.proposalPath && opts.scenes.length) fail('--proposal 与 --scene 不能同时使用');
  if (!opts.listScenes && !opts.dates.length && !opts.proposalPath) {
    fail('必须提供 --date，或使用 --proposal / --list-scenes');
  }

  opts.dates = [...new Set(opts.dates)];
  for (const d of opts.dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail('日期格式应为 YYYY-MM-DD: ' + d);
  }
  for (const t of [opts.from, opts.to]) {
    if (t != null && !/^\d{1,2}:\d{2}$/.test(t)) fail('时间格式应为 HH:MM: ' + t);
  }
  if (!Number.isFinite(opts.max) || opts.max < 1) fail('--max 必须是正整数');
  return opts;
}

function readToken(opts) {
  let token = process.env.BELL_TOKEN || '';
  if (opts.tokenStdin) {
    try { token = fs.readFileSync(0, 'utf8').trim(); }
    catch (e) { fail('读取标准输入 token 失败'); }
  }
  if (!token) {
    fail('缺少 token：设置 BELL_TOKEN 环境变量，或使用 --token-stdin（不要放进命令行参数）');
  }
  return token;
}

function api(token, path, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request({
      host: HOST,
      port: PORT,
      path,
      method: 'POST',
      rejectUnauthorized: false,
      headers: {
        token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        Origin: 'https://' + HOST,
        Referer: 'https://' + HOST + '/'
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error('HTTP ' + res.statusCode + ' ' + path));
        }
        let json;
        try { json = JSON.parse(text); }
        catch (e) { return reject(new Error('返回不是 JSON: ' + path)); }
        if (json && json.status != null && Number(json.status) !== 0 && Number(json.status) !== 200) {
          return reject(new Error('接口失败: ' + (json.msg || json.status)));
        }
        resolve(json ? json.data : null);
      });
    });
    req.setTimeout(30000, () => req.destroy(new Error('请求超时: ' + path)));
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function flattenDevices(nodes, map) {
  if (!Array.isArray(nodes)) return;
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'device') map[n.id] = n.name || n.id;
    if (n.children) flattenDevices(n.children, map);
  }
}

function weekdayIndex(date) {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

function epoch(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss] = String(time || '00:00:00').split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh || 0, mm || 0, ss || 0) / 1000;
}

function timeSeconds(time) {
  const [hh, mm, ss] = String(time || '00:00:00').split(':').map(Number);
  return (hh || 0) * 3600 + (mm || 0) * 60 + (ss || 0);
}

function timeArgSeconds(t) {
  if (t == null) return null;
  const [hh, mm] = t.split(':').map(Number);
  return hh * 3600 + mm * 60;
}

function scheduleAllows(ps, date) {
  if (!ps) return false;
  if (Number(ps.execute_type) === 1) {
    return (ps.execute_date || []).indexOf(date) >= 0;
  }
  const arr = ps.execute_date || [];
  return !!arr[weekdayIndex(date)];
}

// 场景在某天是否生效：
// - 按周场景：看当天 weekday；
// - 日期场景：execute_date 只存起始日，需按 duration 窗口覆盖多天（如 12-14 00:00 起 223200 秒覆盖到 12-16 14:00）；
// - 只看 disable，不看 playstate（停止只保当天，次日自动恢复，停止/空闲场景仍要参与冲突检索）。
function sceneActiveOn(scene, date) {
  const ps = scene.playsetting || {};
  if (Number(ps.execute_type) === 1) {
    const dates = ps.execute_date || [];
    if (dates.indexOf(date) >= 0) return true;
    const duration = Number(scene.duration) || 0;
    const startDate = dates[0];
    if (!(duration > 0) || !startDate) return false;
    const start = epoch(startDate, ps.execute_time || '00:00:00');
    const dayStart = epoch(date, '00:00:00');
    const dayEnd = dayStart + 86400;
    return dayStart < start + duration && dayEnd > start;
  }
  return scheduleAllows(ps, date);
}

function activeOn(task, date, sceneById) {
  if (!task || task.disable) return false;
  const sc = sceneById && sceneById[task.parent_task];
  if (sc) {
    if (sc.disable) return false;
    // 提案场景只用于展示和窗口提醒，不用场景级 playsetting 过滤提案任务。
    if (sc.id !== PROPOSAL_SCENE_ID && !sceneActiveOn(sc, date)) return false;
  }
  return scheduleAllows(task.playsetting, date);
}

function taskDuration(task) {
  const d = Number(task && task.duration);
  if (Number.isFinite(d) && d > 0) return d;
  let sum = 0;
  for (const p of (task && task.playlist) || []) {
    sum += Number(p && p.media_duration) || 0;
  }
  return sum > 0 ? sum : 1;
}

function hasAudio(task) {
  return ((task && task.playlist) || []).some(p => p && p.type === 'media');
}

function hasControl(task) {
  return ((task && task.playlist) || []).some(p => p && p.type === 'control');
}

function priorityRelation(a, b) {
  if (a == null || b == null) return 'unknown';
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'unknown';
  if (x < y) return 'candidate';
  if (x > y) return 'opponent';
  return 'equal';
}

function sceneWindow(scene, date) {
  if (!scene) return null;
  const ps = scene.playsetting || {};
  const duration = Number(scene.duration) || 0;
  if (!(duration > 0)) return null;
  if (Number(ps.execute_type) === 1) {
    const startDate = (ps.execute_date || [])[0];
    if (!startDate) return null;
    const start = epoch(startDate, ps.execute_time || '00:00:00');
    return { start, end: start + duration };
  }
  const arr = ps.execute_date || [];
  if (!arr[weekdayIndex(date)]) return null;
  const start = epoch(date, ps.execute_time || '00:00:00');
  return { start, end: start + duration };
}

function intersect(a, b) {
  const set = new Set(a || []);
  return (b || []).filter(x => set.has(x));
}

function shortDevices(ids, deviceNames, limit) {
  const names = ids.map(id => deviceNames[id] || id);
  if (names.length <= limit) return names.join('、');
  return names.slice(0, limit).join('、') + ' 等' + names.length + '台';
}

function resolveScenes(allScenes, queries) {
  const selected = [];
  for (const q of queries) {
    let hit = allScenes.find(s => s.id === q);
    if (!hit) hit = allScenes.find(s => s.name === q);
    if (!hit) {
      const matches = allScenes.filter(s => String(s.name || '').indexOf(q) >= 0);
      if (matches.length === 1) hit = matches[0];
      else if (matches.length > 1) {
        fail('场景名不唯一: ' + q + ' -> ' + matches.map(s => s.name).join(' / '));
      }
    }
    if (!hit) fail('找不到场景: ' + q);
    if (!selected.find(s => s.id === hit.id)) selected.push(hit);
  }
  return selected;
}

function resolveReceiver(list, deviceNames, label) {
  if (list == null) return [];
  if (!Array.isArray(list)) fail(label + ' 的 receiver 必须是数组');
  const nameToId = new Map();
  for (const id of Object.keys(deviceNames)) {
    const name = deviceNames[id];
    if (name && !nameToId.has(name)) nameToId.set(name, id);
  }
  return list.map(x => {
    const value = String(x == null ? '' : x).trim();
    if (deviceNames[value]) return value;
    if (nameToId.has(value)) return nameToId.get(value);
    fail(label + ' 含未知设备: ' + value + '（请用设备 id 或 section/list 中的完整名称）');
  });
}

function loadProposal(filePath, deviceNames) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    fail('读取提案文件失败: ' + filePath + ' — ' + (e && e.message ? e.message : String(e)));
  }

  const isArray = Array.isArray(raw);
  const tasksInput = isArray ? raw : (raw && raw.tasks);
  if (!Array.isArray(tasksInput) || !tasksInput.length) {
    fail('提案文件缺少非空 tasks 数组');
  }
  const sceneInput = isArray ? {} : (raw.scene || {});

  let scenePs;
  if (sceneInput.playsetting) {
    scenePs = Object.assign({}, sceneInput.playsetting);
  } else {
    scenePs = {
      execute_type: sceneInput.execute_type,
      execute_time: sceneInput.execute_time || sceneInput.time || '00:00:00',
      execute_date: sceneInput.execute_date || []
    };
  }
  if (typeof scenePs.execute_date === 'string') scenePs.execute_date = [scenePs.execute_date];
  if (!Array.isArray(scenePs.execute_date)) scenePs.execute_date = [];
  if (scenePs.execute_type == null) {
    scenePs.execute_type = scenePs.execute_date.some(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))) ? 1 : 0;
  }
  scenePs.execute_type = Number(scenePs.execute_type) === 1 ? 1 : 0;
  if (!scenePs.execute_time) scenePs.execute_time = '00:00:00';

  const firstTaskWithPriority = tasksInput.find(t => t && t.priority != null);
  const scene = {
    id: PROPOSAL_SCENE_ID,
    name: String(sceneInput.name || '未命名提案场景'),
    priority: sceneInput.priority != null
      ? Number(sceneInput.priority)
      : (firstTaskWithPriority ? Number(firstTaskWithPriority.priority) : null),
    disable: !!sceneInput.disable,
    duration: Number(sceneInput.duration) || 0,
    receiver: resolveReceiver(sceneInput.receiver || [], deviceNames, '提案场景'),
    playsetting: scenePs
  };

  const tasks = tasksInput.map((t, i) => {
    if (!t || typeof t !== 'object') fail('提案任务 #' + (i + 1) + ' 不是对象');
    const name = String(t.name || ('提案任务' + (i + 1)));
    const receiver = resolveReceiver(t.receiver, deviceNames, '提案任务 ' + name);
    if (!receiver.length) fail('提案任务 ' + name + ' 的 receiver 为空');

    const time = t.execute_time || t.time;
    if (!time) fail('提案任务 ' + name + ' 缺少 execute_time/time');

    let executeType = t.execute_type;
    let executeDate = t.execute_date || t.dates;
    if (typeof executeDate === 'string') executeDate = [executeDate];
    if (executeType == null) {
      executeType = Array.isArray(executeDate) && executeDate.some(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))) ? 1 : 0;
    }
    executeType = Number(executeType) === 1 ? 1 : 0;

    if (!Array.isArray(executeDate)) {
      if (executeType === 1) fail('提案任务 ' + name + ' 缺少 execute_date 日期数组');
      executeDate = ['', '', '', '', '', '', ''];
    }
    if (executeType === 0) {
      executeDate = executeDate.map(v => (v === true || v === 1 || v === 'loop' ? 'loop' : ''));
    } else if (!executeDate.filter(Boolean).length) {
      fail('提案任务 ' + name + ' 的 execute_date 为空');
    }

    let duration = Number(t.duration) || 0;
    let playlist = Array.isArray(t.playlist) ? t.playlist : null;
    if (!playlist || !playlist.length) {
      if (!(duration > 0)) fail('提案任务 ' + name + ' 需要 playlist，或 duration>0');
      playlist = [{ type: 'media', name: String(t.media_name || '（未命名媒体）'), media_duration: duration }];
    }

    return {
      id: PROPOSAL_SCENE_ID + ':' + i,
      name,
      parent_task: PROPOSAL_SCENE_ID,
      receiver,
      priority: t.priority != null ? Number(t.priority) : scene.priority,
      disable: !!t.disable,
      force: !!t.force,
      duration,
      playlist,
      playsetting: {
        execute_type: executeType,
        execute_time: String(time),
        execute_date: executeDate
      }
    };
  });

  return { scene, tasks };
}

function deriveProposalDates(proposal) {
  const dates = new Set();
  for (const t of proposal.tasks) {
    if (Number(t.playsetting.execute_type) !== 1) continue;
    for (const d of t.playsetting.execute_date || []) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(d))) dates.add(String(d));
    }
  }
  return [...dates].sort();
}

function pad(n) { return String(n).padStart(2, '0'); }

function formatTime(sec) {
  sec = Math.floor(sec);
  return pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor((sec % 3600) / 60)) + ':' + pad(sec % 60);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) return usage();

  const token = readToken(opts);

  const all = await api(token, '/api/broadcast/list', { name: '', execute_type: -1, parent: '' });
  if (!Array.isArray(all)) fail('广播列表返回格式异常');

  let section = null;
  try { section = await api(token, '/api/section/list', {}); }
  catch (e) { section = null; }

  const deviceNames = {};
  flattenDevices(section, deviceNames);

  const tasks = all.filter(t => t && t.parent_task);
  const scenes = all.filter(t => t && !t.parent_task);
  const sceneById = {};
  scenes.forEach(s => { sceneById[s.id] = s; });

  if (opts.listScenes) {
    const rows = scenes
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'))
      .map(s => ({
        id: s.id,
        name: s.name,
        priority: s.priority,
        mode: Number((s.playsetting || {}).execute_type) === 1 ? '日期' : '按周',
        time: (s.playsetting || {}).execute_time,
        receiver: (s.receiver || []).length,
        disable: !!s.disable
      }));
    if (opts.json) console.log(JSON.stringify(rows, null, 2));
    else {
      console.log('场景数: ' + rows.length);
      console.log('id\t优先级\t方式\t时间\t设备\t停用\t名称');
      rows.forEach(r => console.log([r.id, r.priority, r.mode, r.time, r.receiver, r.disable ? '是' : '否', r.name].join('\t')));
    }
    return;
  }

  let selectedScenes = [];
  let selectedIds = null;
  let proposal = null;
  if (opts.proposalPath) {
    proposal = loadProposal(opts.proposalPath, deviceNames);
    sceneById[proposal.scene.id] = proposal.scene;
    if (!opts.dates.length) {
      opts.dates = deriveProposalDates(proposal);
      if (!opts.dates.length) fail('提案只有按周任务，请用 --date 指定检查日期');
    }
    selectedScenes = [proposal.scene];
    selectedIds = new Set([proposal.scene.id]);
  } else if (opts.scenes.length) {
    selectedScenes = resolveScenes(scenes, opts.scenes);
    selectedIds = new Set(selectedScenes.map(s => s.id));
  }

  const fromSec = timeArgSeconds(opts.from);
  const toSec = timeArgSeconds(opts.to);

  const candidates = proposal ? proposal.tasks.filter(t => {
    if (!opts.includeControl && !hasAudio(t)) return false;
    if (opts.includeControl && !hasAudio(t) && !hasControl(t)) return false;
    return true;
  }) : tasks.filter(t => {
    if (selectedIds && !selectedIds.has(t.parent_task)) return false;
    if (!opts.includeControl && !hasAudio(t)) return false;
    if (opts.includeControl && !hasAudio(t) && !hasControl(t)) return false;
    return true;
  });

  const conflicts = [];
  const warnings = [];
  let candidateCount = 0;

  for (const date of opts.dates) {
    for (const cand of candidates) {
      if (!activeOn(cand, date, sceneById)) continue;
      const candStartSec = timeSeconds((cand.playsetting || {}).execute_time);
      if (fromSec != null && candStartSec < fromSec) continue;
      if (toSec != null && candStartSec > toSec) continue;
      candidateCount++;

      const candScene = sceneById[cand.parent_task] || null;
      const candStart = epoch(date, (cand.playsetting || {}).execute_time);
      const candEnd = candStart + taskDuration(cand);

      const win = sceneWindow(candScene, date);
      let outsideWindow = false;
      if (win && (candStart < win.start || candStart >= win.end)) {
        outsideWindow = true;
        warnings.push({
          date,
          task: cand.name,
          scene: candScene ? candScene.name : cand.parent_task,
          message: '任务发生时间在场景窗口外，可能不会执行'
        });
      }

      for (const opp of tasks) {
        if (opp.id === cand.id) continue;
        // 未指定候选场景时每个任务对只报告一次，避免 A→B 与 B→A 重复
        if (!selectedIds && String(cand.id) > String(opp.id)) continue;
        if (!activeOn(opp, date, sceneById)) continue;
        if (!opts.includeControl && !hasAudio(opp)) continue;
        if (opts.includeControl && !hasAudio(opp) && !hasControl(opp)) continue;

        const shared = intersect(cand.receiver || [], opp.receiver || []);
        if (!shared.length) continue;

        const oppStart = epoch(date, (opp.playsetting || {}).execute_time);
        const oppEnd = oppStart + taskDuration(opp);
        const overlap = Math.min(candEnd, oppEnd) - Math.max(candStart, oppStart);
        if (overlap <= 0) continue;

        const oppScene = sceneById[opp.parent_task] || null;
        const candPri = candScene ? candScene.priority : cand.priority;
        const oppPri = oppScene ? oppScene.priority : opp.priority;

        conflicts.push({
          date,
          candidate: {
            id: cand.id,
            name: cand.name,
            scene: candScene ? candScene.name : cand.parent_task,
            sceneId: cand.parent_task,
            priority: candPri,
            time: (cand.playsetting || {}).execute_time,
            duration: taskDuration(cand),
            audio: hasAudio(cand),
            control: hasControl(cand),
            outsideSceneWindow: outsideWindow
          },
          opponent: {
            id: opp.id,
            name: opp.name,
            scene: oppScene ? oppScene.name : opp.parent_task,
            sceneId: opp.parent_task,
            priority: oppPri,
            time: (opp.playsetting || {}).execute_time,
            duration: taskDuration(opp),
            audio: hasAudio(opp),
            control: hasControl(opp),
            disable: !!opp.disable,
            force: !!opp.force
          },
          sharedDevices: shared,
          sharedCount: shared.length,
          overlapSeconds: overlap,
          samePriority: candPri != null && oppPri != null && Number(candPri) === Number(oppPri),
          priorityRelation: priorityRelation(candPri, oppPri)
        });
      }
    }
  }

  // 提案内部也要查：同一批新增任务之间同时间、同设备重叠同样需要用户抉择。
  if (proposal) {
    for (const date of opts.dates) {
      for (let i = 0; i < candidates.length; i++) {
        const a = candidates[i];
        if (!activeOn(a, date, sceneById)) continue;
        const aStartSec = timeSeconds((a.playsetting || {}).execute_time);
        if (fromSec != null && aStartSec < fromSec) continue;
        if (toSec != null && aStartSec > toSec) continue;
        const aStart = epoch(date, (a.playsetting || {}).execute_time);
        const aEnd = aStart + taskDuration(a);
        const aScene = sceneById[a.parent_task] || null;

        for (let j = i + 1; j < candidates.length; j++) {
          const b = candidates[j];
          if (!activeOn(b, date, sceneById)) continue;
          const shared = intersect(a.receiver || [], b.receiver || []);
          if (!shared.length) continue;

          const bStart = epoch(date, (b.playsetting || {}).execute_time);
          const bEnd = bStart + taskDuration(b);
          const overlap = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
          if (overlap <= 0) continue;

          const bScene = sceneById[b.parent_task] || null;
          const aPri = aScene ? aScene.priority : a.priority;
          const bPri = bScene ? bScene.priority : b.priority;
          conflicts.push({
            date,
            internal: true,
            candidate: {
              id: a.id,
              name: a.name,
              scene: aScene ? aScene.name : a.parent_task,
              sceneId: a.parent_task,
              priority: aPri,
              time: (a.playsetting || {}).execute_time,
              duration: taskDuration(a),
              audio: hasAudio(a),
              control: hasControl(a),
              outsideSceneWindow: false
            },
            opponent: {
              id: b.id,
              name: b.name,
              scene: bScene ? bScene.name : b.parent_task,
              sceneId: b.parent_task,
              priority: bPri,
              time: (b.playsetting || {}).execute_time,
              duration: taskDuration(b),
              audio: hasAudio(b),
              control: hasControl(b),
              disable: false,
              force: !!b.force
            },
            sharedDevices: shared,
            sharedCount: shared.length,
            overlapSeconds: overlap,
            samePriority: aPri != null && bPri != null && Number(aPri) === Number(bPri),
            priorityRelation: priorityRelation(aPri, bPri)
          });
        }
      }
    }
  }

  conflicts.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const at = timeSeconds(a.candidate.time);
    const bt = timeSeconds(b.candidate.time);
    if (at !== bt) return at - bt;
    return String(a.candidate.name).localeCompare(String(b.candidate.name), 'zh-CN');
  });

  const risks = conflicts.filter(c => c.priorityRelation !== 'candidate');
  const shown = opts.risksOnly ? risks : conflicts;
  const summary = {
    host: HOST,
    mode: proposal ? 'proposal' : 'existing',
    dates: opts.dates,
    scenes: selectedScenes.map(s => ({ id: s.id, name: s.name })),
    proposal: proposal ? {
      scene: proposal.scene.name,
      priority: proposal.scene.priority,
      tasks: proposal.tasks.length
    } : null,
    tasksTotal: tasks.length,
    scenesTotal: scenes.length,
    candidates: candidateCount,
    conflictPairs: conflicts.length,
    riskPairs: risks.length,
    priority: {
      candidateWins: conflicts.filter(c => c.priorityRelation === 'candidate').length,
      opponentWins: conflicts.filter(c => c.priorityRelation === 'opponent').length,
      equal: conflicts.filter(c => c.priorityRelation === 'equal').length,
      unknown: conflicts.filter(c => c.priorityRelation === 'unknown').length
    },
    conflictCandidates: new Set(conflicts.map(c => c.date + '|' + c.candidate.id)).size,
    internalPairs: conflicts.filter(c => c.internal).length,
    warnings: warnings.length
  };

  if (opts.json) {
    console.log(JSON.stringify({ summary, warnings, conflicts: shown }, null, 2));
  } else {
    console.log('佳石智空冲突检测（只读）');
    if (proposal) console.log('模式: 新建前预检（只读，未创建任何场景或任务）');
    console.log('日期: ' + opts.dates.join(', '));
    if (selectedScenes.length) {
      console.log((proposal ? '提案场景: ' : '候选场景: ') + selectedScenes.map(s => s.name).join(' / '));
    }
    if (opts.from || opts.to) console.log('时间范围: ' + (opts.from || '00:00') + ' - ' + (opts.to || '23:59'));
    if (proposal) {
      console.log('现有任务 ' + summary.tasksTotal + ' 条，场景 ' + summary.scenesTotal + ' 个；提案任务 ' + summary.candidates + ' 条');
    } else {
      console.log('任务 ' + summary.tasksTotal + ' 条，场景 ' + summary.scenesTotal + ' 个；候选任务 ' + summary.candidates + ' 条');
    }
    if (opts.risksOnly) console.log('只显示风险对（同优先级 / 候选可能被覆盖 / 优先级未知）');
    console.log('');

    let printed = 0;
    let lastKey = '';
    for (const c of shown) {
      if (printed >= opts.max) {
        console.log('... 明细已截断（--max ' + opts.max + '），用 --json 或调大 --max 查看全部');
        break;
      }
      const key = c.date + '|' + c.candidate.id;
      if (key !== lastKey) {
        lastKey = key;
        const pri = c.candidate.priority == null ? '?' : c.candidate.priority;
        console.log('[' + c.date + '] ' + (proposal ? '[提案] ' : '') + c.candidate.name +
          '  (' + c.candidate.scene + ', 优先级 ' + pri + ', ' + Math.round(c.candidate.duration) + 's)');
        if (c.candidate.outsideSceneWindow) console.log('  [窗口] 发生在所属场景窗口外，可能不会执行');
      }
      const oppPri = c.opponent.priority == null ? '?' : c.opponent.priority;
      const candPri = c.candidate.priority == null ? '?' : c.candidate.priority;
      let label;
      if (c.priorityRelation === 'candidate') label = '[优先覆盖]';
      else if (c.priorityRelation === 'opponent') label = '[被覆盖]';
      else if (c.priorityRelation === 'equal') label = '[同优先级]';
      else label = '[优先级未知]';
      const typeText = c.internal ? '提案内' : (c.opponent.control && !c.opponent.audio ? 'control' : 'media');
      console.log('  ' + label + ' ' + c.opponent.scene + ' / ' + c.opponent.name +
        ' | 共享 ' + c.sharedCount + ' 台: ' + shortDevices(c.sharedDevices, deviceNames, 6) +
        ' | 重叠 ' + Math.round(c.overlapSeconds) + 's' +
        ' | 优先级 ' + candPri + ' vs ' + oppPri + (c.samePriority ? '（同优先级风险）' : '') +
        ' | ' + typeText);
      printed++;
    }

    if (warnings.length) {
      console.log('');
      console.log('场景窗口警告:');
      warnings.slice(0, 20).forEach(w => console.log('  [' + w.date + '] ' + w.task + ' — ' + w.message));
      if (warnings.length > 20) console.log('  ... 共 ' + warnings.length + ' 条');
    }

    console.log('');
    console.log('汇总: 重叠对 ' + summary.conflictPairs +
      '（候选优先 ' + summary.priority.candidateWins +
      '，同优先级 ' + summary.priority.equal +
      '，候选被覆盖 ' + summary.priority.opponentWins +
      '，未知 ' + summary.priority.unknown +
      (proposal ? '；其中提案内 ' + summary.internalPairs : '') + '）' +
      '；风险对 ' + summary.riskPairs +
      '；涉及候选任务 ' + summary.conflictCandidates + ' 条；窗口警告 ' + summary.warnings + ' 条');
    console.log('说明: 优先级关系按“数字小=优先级高”计算；“候选优先”仍需厂家确认是否真正压制。');
    if (!shown.length) console.log('未发现需要显示的重叠项。');
    if (proposal) {
      console.log('');
      if (conflicts.length) {
        console.log('预检结论: 发现 ' + conflicts.length + ' 对冲突，涉及 ' + summary.conflictCandidates + ' 条提案任务。');
        console.log('请先把冲突清单交给用户选择，不要直接创建。可选处理:');
        console.log('  1) 调整提案时间；2) 缩小接收设备；3) 调整新场景优先级（需确认平台调度规则）；4) 接受风险继续；5) 取消。');
      } else {
        console.log('预检结论: 未发现与现有任务的冲突；仍需用户确认字段后再创建。');
      }
    }
  }

  if (opts.failOnConflict && shown.length) process.exitCode = 1;
}

main().catch(err => {
  console.error('错误: ' + (err && err.message ? err.message : String(err)));
  process.exit(2);
});
