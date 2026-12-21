# Qoder Skills

Credv 常用的 Qoder Skills 合集（公开仓库）。每个 Skill 独立放在 `.qoder/skills/<skill-name>/` 下，便于用 Qoder 项目级直接加载，也支持一键安装到用户级目录。

## 仓库结构

```text
.qoder/skills/
└─ zhikong-bell/
   ├─ SKILL.md
   ├─ references/
   │  ├─ platform-api.md
   │  └─ conflict-check.md
   └─ scripts/
      └─ check-conflicts.cjs
README.md
install.ps1
.gitignore
```

后续新增技能直接放到 `.qoder/skills/<skill-name>/`，至少包含 `SKILL.md`。

## 当前技能

| 技能 | 说明 |
| --- | --- |
| `zhikong-bell` | 佳石智空中控平台（融合管理平台）铃声任务场景管理与冲突检测 |

`zhikong-bell` 仓库内不保存 token、Cookie、密码或平台登录凭据。脚本只读取 `BELL_TOKEN` 环境变量；平台登录和授权仍需在每台电脑的 Qoder 内置浏览器中由本人完成。

## 方式一：项目级使用（推荐，免安装）

```bash
git clone https://github.com/Credv/qoder-skills.git
```

用 Qoder 打开 `qoder-skills` 仓库目录，Qoder 会自动发现 `.qoder/skills/` 下的全部技能。以后更新只需：

```bash
git pull
```

适合把该仓库作为技能维护专用工作区，或让同事直接打开该仓库使用。

## 方式二：安装到用户级（任意 Qoder 工作区可用）

先克隆仓库，再在仓库目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

默认把仓库内全部技能安装到当前用户级 Skill 目录：

- Qoder CN：`%USERPROFILE%\.qoder-cn\skills\`
- Qoder 国际版：`%USERPROFILE%\.qoder\skills\`

只安装指定技能（多个技能用逗号分隔）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Skill zhikong-bell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Skill zhikong-bell,other-skill
```

如果已有同名用户级 Skill，脚本会先把它重命名为 `<skill-name>.backup-时间戳`，不会直接删除。

安装或更新后，重启 Qoder 或执行 `/skills reload`，再用 `/skills list` 确认。

### 可选：Junction 自动跟随仓库更新

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Mode Junction
```

用户级目录会变成指向当前仓库 `.qoder\skills\<skill-name>` 的目录联接。以后在仓库执行 `git pull`，用户级 Skill 即同步更新（Qoder 内重新加载或重启会话后生效）。如果不希望使用联接，使用默认的 `Copy` 模式即可。

如需指定其他 Qoder 用户目录：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -QoderHome "D:\path\to\.qoder-cn"
```

## 日常更新

| 使用方式 | 更新方法 |
| --- | --- |
| 项目级（Qoder 打开仓库） | `git pull`，然后重开会话或 `/skills reload` |
| 用户级 Junction | `git pull`，然后重开会话或 `/skills reload` |
| 用户级 Copy | `git pull`，再运行一次 `install.ps1`（可用 `-Skill` 只更新指定技能） |

## 上传 ZIP / `.skill` 手动安装

把某个 Skill 目录压缩为 ZIP（压缩包顶层目录名为技能名，例如 `zhikong-bell`）：

```powershell
Compress-Archive -Path .\.qoder\skills\zhikong-bell -DestinationPath .\zhikong-bell.zip
```

然后在 Qoder 中打开 `Extensions → Skills → Add Skills → Upload Skill`，选择该 ZIP 或 `.skill` 文件导入。此方式不会自动同步，更新后需重新导入。

## 使用注意事项

- 严格执行各 Skill 的 `SKILL.md` 中的安全红线：已有任务默认只读；修改需用户明确授权；不得整体禁用或关闭场景；涉及正常冬令时改动必须逐次确认。
- 固定日期场景不要提前点【运行】，避免平台提前结束有效期。
- 冲突判断必须用任务级 `receiver`，并纳入所有未禁用场景（`sleep`、`stop`、`idle`），不能只看运行状态。
