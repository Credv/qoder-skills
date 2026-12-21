# 平台接口与数据模型

## 传输与认证

- 地址：`https://192.168.200.252`（443）。
- 认证头：`token: <sessionStorage.getItem("token")>`。
- 证书过期（CN=jiasion.net），Node 请求使用 `rejectUnauthorized:false`；不要把 token 写入文件或日志。
- 内置浏览器若因证书打不开，可起本地反向代理 `127.0.0.1:18642 → https://192.168.200.252:443`，转发时去掉 `Set-Cookie` 的 `Domain`/`Secure` 并改写 `Location`。

## 接口清单（已实测）

| 方法 | 路径 | Body | 说明 |
| --- | --- | --- | --- |
| POST | `/api/broadcast/list` | `{"name":"","execute_type":-1,"parent":""}` | 返回全部广播记录（场景 + 子任务），约 900+ 条 |
| POST | `/api/broadcast/new` | 完整任务/场景对象，`id:""` | 新建场景或子任务 |
| POST | `/api/broadcast/update` | 完整对象（含 id） | 修改；必须提交完整字段 |
| POST | `/api/broadcast/delete` | `{"id":["..."]}` | 删除；本 skill 禁止使用 |
| POST | `/api/section/list` | `{}` | 分区/设备树，设备节点 `id` 为 8 位接收端 id |
| GET | `/api/media/dir/list` | - | 媒体目录 |
| GET | `/api/media/list?id=<folder>` | - | 目录下媒体 |
| GET | `/api/server/weekday` | - | 服务器当前 weekday 索引（0=周一） |

响应统一为 `{status, msg, data}`；广播列表实测成功时 `status=0`（部分接口可能返回 200），判定成功需同时接受 0 与 200。广播列表的 `data` 是数组。

前端保存逻辑（已从打包代码核对）：

- 子任务：设备树勾选的 `device` 节点 id 组成 `receiver`；`playsetting.execute_time = start_time`；`sub_type=0`；`disable = !启用`。
- 场景：`receiver` 同样取设备节点；日期模式由开始/结束日期时间计算 `duration`；`playsetting.execute_date=[开始日期]`、`execute_time=开始时间`；`disable=!启用`。

## 广播记录字段

| 字段 | 说明 |
| --- | --- |
| `id` | 记录 id |
| `name` | 名称；场景名或任务名 |
| `parent_task` | 空字符串 = 场景；否则为所属场景 id |
| `priority` | 优先级，越小越高；子任务继承场景 |
| `receiver` | 8 位设备 id 数组；任务级为准 |
| `playlist` | 播放项数组；见下 |
| `playsetting.execute_type` | `1` 日期；`0` 按周 |
| `playsetting.execute_time` | `HH:MM:00` |
| `playsetting.execute_date` | 日期模式：`["YYYY-MM-DD",...]`；按周模式：7 元素 `["loop"/"",...]`，0=周一…6=周日 |
| `duration` | 秒。场景为有效期窗口；任务通常 0。**平台漏洞（供应商 2026-12-16 同步）：固定日期场景若提前点【运行】，有效期会从实际启动时刻起算并提前结束**，例如配置 12-14 00:00 至 12-16 14:00 的高二月考场景提前启动后，12-16 04:00 即结束，未覆盖 16 日早间任务。固定日期场景不要提前打开。 |
| `volume` | 音量，考试任务 45 |
| `random` / `force` / `mute` | 播放选项；考试任务 `random=false`、`force=true` |
| `sub_type` | 子任务为 0 |
| `custom_receiver` | 是否自定义接收；**API 新建时若 receiver 与场景不同（如听力排除教室），必须设 `custom_receiver:true`，否则服务端会按场景接收设备补齐覆盖你传的 receiver**（2026-12-15 实测） |
| `disable` | 是否真正停用：`true` 时子任务/整个场景及其全部子任务失效（场景禁用=编辑弹窗的【禁用】开关） |
| `template` / `parent` | 场景模板信息，前端新建场景会带；API 新建场景建议先走 UI |
| `playstate` | 运行态，只读。`state=stop`（卡片【设置】→【停止】）只停止当天，按周/生效期内场景次日自动恢复；不可把 stop 当作长期停用，冲突检索也不能因此排除 |

### playlist 项

```json
{
  "start": 0,
  "start_time": null,
  "type": "media",
  "id": "689f1b0bce7f17128fe2ca2b",
  "name": "预备铃.mp3",
  "duration": 0,
  "media_duration": 18,
  "url": "",
  "schedule_time": 0,
  "force": false,
  "note": "",
  "is_stream": false,
  "Streams": null,
  "durationFormat": ["00", "00", "00"],
  "index": 0
}
```

- `type="media"`：音频，参与音频冲突判断；`media_duration` 为实际秒数（新建时取整）。
- `type="control"`：设备控制（如“上课/下课”），不算音频，但同一时刻可能与铃声任务同时执行；用 `--include-control` 单独检查。
- 一个任务可有多项；总时长约等于 `Σmedia_duration`（`duration>0` 时优先 `duration`）。

## 新建子任务示例

`POST /api/broadcast/new`

```json
{
  "id": "",
  "name": "12.14 预备铃 07:25",
  "priority": 20,
  "receiver": ["2a2bcb56", "344e40eb", "097f41e4", "5b1b49de", "bf5cdabb", "77f3fa55"],
  "playlist": [{
    "start": 0, "start_time": null, "type": "media",
    "id": "689f1b0bce7f17128fe2ca2b", "name": "预备铃.mp3",
    "duration": 0, "media_duration": 18, "url": "",
    "schedule_time": 0, "force": false, "note": "", "is_stream": false,
    "Streams": null, "durationFormat": ["00", "00", "00"], "index": 0
  }],
  "volume": 45,
  "random": false,
  "duration": 0,
  "playsetting": {"execute_type": 1, "execute_time": "07:25:00", "execute_date": ["2026-12-14"]},
  "force": true,
  "custom_receiver": false,
  "sub_type": 0,
  "parent_task": "6b1a0653c1748fa0e3b0f4b0",
  "disable": false
}
```

修改用 `/api/broadcast/update`，在完整对象上带 `id`。不要只提交变化字段。

## 新建场景示例（字段参考）

```json
{
  "id": "",
  "name": "高二月考202612月",
  "priority": 20,
  "receiver": ["2a2bcb56", "344e40eb", "097f41e4", "5b1b49de", "bf5cdabb", "77f3fa55"],
  "playlist": [],
  "volume": 45,
  "random": false,
  "duration": 223200,
  "playsetting": {"execute_type": 1, "execute_time": "00:00:00", "execute_date": ["2026-12-14"]},
  "force": false,
  "custom_receiver": false,
  "sub_type": 0,
  "parent_task": "",
  "disable": false
}
```

`duration` = 结束时间 − 开始时间（秒）。12.14 00:00 → 12.16 14:00 = 223200。实际新建场景优先走页面，因为服务器还会补 `parent`/`template` 等模板字段。

**固定日期场景提前启动漏洞（2026-12-16 供应商同步）：** 场景若在预定开始日期时间之前被点【运行】，实际生效不是按配置的开始/结束时间，而是从提前启动时刻起算并提前结束。实例：高二月考场景配置 12-14 00:00–12-16 14:00，周六提前启动后跑到 12-16 04:00 就结束了，导致 16 日早间考试任务失效。以后固定日期任务不要提前打开，到预定时间再启动。

## 当前场景常量（2026-12 实测）

| 场景 | id | 优先级 | 运行方式 | 窗口 | 接收设备 |
| --- | --- | --- | --- | --- | --- |
| 高一月考202612月 | `6b18bf61c1748fa0e3b0f3f0` | 20 | 日期 2026-12-14 00:00 | 223200s（至 12.16 14:00） | 10 台 |
| 高二月考202612月 | `6b1a0653c1748fa0e3b0f4b0` | 20 | 日期 2026-12-14 00:00 | 223200s（至 12.16 14:00） | 6 台 |
| 高三月考202612月 | `6b1a066cc1748fa0e3b0f4b1` | 20 | 日期 2026-12-14 00:00 | 223200s（至 12.16 14:00） | 7 台 |
| 冬令时-高一 | `6ae544c5d3dbaa56afc2eeea` | 20 | 周一到周五 07:20 | 56400s（至 23:00） | 11 台 |
| 冬令时-高二 | `69b4c8d03816f72822f1ff6d` | 20 | 周一到周五 07:20 | 56400s | 6 台 |
| 冬令时-高三 | `6ae5446fd3dbaa56afc2eec8` | 20 | 周一到周五 07:20 | 56400s | 7 台 |
| 户外广播提醒-冬令时 | `6ae542fbd3dbaa56afc2ee9d` | 20 | 周一到周五 07:20 | 56400s | 3 台（部分任务 24 台） |

## 设备常量

### 高一（R1，10 台）

| id | 名称 |
| --- | --- |
| `fcbf030b` | 3-201 |
| `ad557d79` | 高一五班 |
| `45f3cc50` | 高一6班 |
| `7f3465c0` | 高一7班 |
| `03eee326` | 高一8班 |
| `8240915b` | AI自习室（3-301；英语听力需排除） |
| `3ba1898b` | 高一1班 |
| `fae5233c` | 高一2班 |
| `2def109a` | 高一3班 |
| `59631ca0` | 高一4班 |

### 高二（R2，6 台）

| id | 名称 |
| --- | --- |
| `2a2bcb56` | 高二5班 |
| `344e40eb` | 高二二班 |
| `097f41e4` | 高二六班（夏华） |
| `5b1b49de` | 高二三班（夏华） |
| `bf5cdabb` | 高二四班（夏华） |
| `77f3fa55` | 高二一班 |

### 高三（R3，7 台）

| id | 名称 |
| --- | --- |
| `3c4120a2` | 高三6班 |
| `b184ab4d` | 高三5班 |
| `5c1d0aca` | 高三4班 |
| `cd54cbe6` | 高三3班 |
| `97909766` | 高三2班 |
| `9b002b6d` | 高三1班 |
| `19e435f6` | 备用教室（2-407；英语听力需排除） |

## 媒体常量

| 用途 | id | 文件 | 秒 |
| --- | --- | --- | --- |
| 预备铃 | `689f1b0bce7f17128fe2ca2b` | 预备铃.mp3 | 18.49 |
| 上课铃 | `689f1b0cce7f17128fe2ca34` | 上课铃1.mp3 | 20.00 |
| 下课铃 | `689f1b0bce7f17128fe2ca26` | 下课铃.mp3 | 16.69 |
| 晚自习下课 | `689f1aa0ce7f17128fe2ca0f` | 爱的纪念 下课铃声.mp3 | 22 |
| 考生入场 | `689f1aa0ce7f17128fe2ca16` | 1考生进场.mp3-16-29.mp3 | 12.22 |
| 发答题卡 | `689f1aa0ce7f17128fe2ca0e` | 发答题卡.mp3 | 3.17 |
| 分发试卷 | `689f1aa0ce7f17128fe2ca17` | 分发试卷.mp3.mp3 | 6.19 |
| 考试开始 | `694b97eebe79c02559bb804c` | 考试开始.mp3.mp3 | 10.23 |
| 离结束15分钟 | `689f1aa0ce7f17128fe2ca15` | 离考试结束还有15分钟.mp3.mp3 | 7.94 |
| 考试结束 | `689f1aa0ce7f17128fe2ca12` | 考试结束.mp3.mp3 | 10.23 |
| 英语听力试音 | `68aff8d914c34b6e28b18d46` | 英语考试听力试音.mp3 | 约 130 |

新建时 `media_duration` 取 `Math.floor(秒数)`；媒体文件以平台媒体库实际存在为准，听力正式音频未到不要创建。

## 冬令时晚自习时刻（2026-12 实测）

| 年级 | 时刻 |
| --- | --- |
| 高一/高二 | 18:45 晚预备1、18:50 晚上课1、20:20 晚下课1、20:32 晚预备2、20:35 晚上课2、21:50 晚下课 |
| 高三 | 18:45 晚预备1、18:50 晚上课1、20:20 晚下课1、20:32 晚预备2、20:35 晚上课2、22:20 晚下课 |

- 周五 21:30 的下课铃是周五特殊规则，考试晚自习不录入。
- 冬令时任务多为周一到周五生效；考试晚自习只抄需要的周一/周二（高三到周四）。
- “冬令时-高一”和“户外广播提醒-冬令时”里有部分任务接收 24 台（全校），不是纯年级设备；判断冲突必须看任务级 `receiver`。
