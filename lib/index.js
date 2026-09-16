/**
 * dsh-mall host entry: mounts the market's HTTP routes once the
 * profile composes the webServer service, registers the settings
 * namespace for the GitHub token (rc.7+ hosts), installs the
 * find_dsh_mall_plugin tool, and provisions the /dsh-mall skill.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mountMarketRoutes } from "./routes.js";
import { installFindTool } from "./find.js";
import { installMarketSettings } from "./settings.js";
import { startAutoUpdate, stopAutoUpdate } from "./auto-update.js";
import { startAwesomeRefresh } from "./awesome.js";
import { startTagsRefresh } from "./tags.js";
import { startHotData } from "./hotdata.js";
export const name = 'dsh-mall';
/** Host process start time (ms): installs after this need a restart to take effect. */
export const STARTED_AT = Date.now();
function argvProfile() {
    const argv = process.argv;
    const flag = argv.indexOf('--profile');
    if (flag !== -1 && flag + 1 < argv.length && !argv[flag + 1].startsWith('-'))
        return argv[flag + 1];
    return undefined;
}
/** /dsh-mall skill: 落盘到 <dshHome>/skills/dsh-mall.md（官方 filesystem
 *  provider 的 USER_DSH_RANK 根，watcher 自动发现）；卸载时删除。 */
const SKILL_MARKDOWN = [
    '---',
    'name: dsh-mall',
    'description: 在本地 DSH 商场（dsh-mall 插件，全量收录 GitHub #dsh-plugin 生态）中按用户需求查找插件与相关工具（插件和非插件都会返回并标注类别）并给出推荐。当用户想找插件、问有没有某种功能的插件、想装什么东西时使用。',
    '---',
    '',
    '# DSH 商场查找',
    '',
    '用户想在 DeepSeek Harness 里找插件或相关工具时，调用 find_dsh_mall_plugin 工具（参数 query 用用户原话）。',
    '',
    '本 skill 只允许调用 find_dsh_mall_plugin 这一个工具，不要调用其他工具。',
    '',
    '回复要求：',
    '1. 列出工具返回的推荐条目（名称、star、一句话说明、插件/非插件标注、安装命令）。',
    '2. 给出你自己的推荐意见（为什么推荐第一个）。',
    '3. 回答的最后一行必须是工具返回的按钮链接（markdown 链接，文字跟随用户消息的语言：中文会话用「打开 DSH 商场查看插件详情」，英文会话用「Open DSH Mall to view plugin details」），链接网址原样保留、不要修改。',
].join('\n');
function ensureSkill(profile) {
    const home = process.env.DSH_HOME ?? join(process.env.HOME ?? '', '.dsh');
    const file = join(home, 'skills', 'dsh-mall.md');
    let wrote = false;
    try {
        let existing = '';
        try {
            existing = readFileSync(file, 'utf8');
        }
        catch { /* 不存在 */ }
        if (existing !== SKILL_MARKDOWN) {
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, SKILL_MARKDOWN);
            wrote = true;
        }
    }
    catch { /* 技能落盘失败不影响商场主体 */ }
    return () => {
        // 卸载清理的时序陷阱（与 dsh-glm / dsh-code-graph 同款）：重装配是「新代先 apply、
        // 旧代后 dispose」，立即删除会把仍在用的技能文件删掉。延迟一拍 + 二次校验，并且
        // 只在「内容仍是我们写的那份」时才删——用户改过的技能文件一律保留。
        const timer = setTimeout(() => {
            try {
                if (stillInstalled(home))
                    return;
                if (!existsSync(file))
                    return;
                if (readFileSync(file, 'utf8') !== SKILL_MARKDOWN)
                    return;
                rmSync(file);
            }
            catch { /* 忽略 */ }
        }, 1500);
        if (typeof timer.unref === 'function')
            timer.unref();
    };
}
/**
 * 本插件是否仍列在装配清单里（profile 的 bundles/dependencies 或超级注入器 registry）。
 *
 * 卸载清理只在「确属卸载」时才删用户可见产物（预设目录 / 技能文件）：重装配时清单里
 * 仍然有本插件，真卸载时它已被移除。清单读不到时按「仍安装」处理——宁可留下一个
 * 文件，也不能把正在用的资产删掉。
 * @param dshHome - harness home（DSH_HOME 或 ~/.dsh）。
 * @returns true 表示清单里仍有 dsh-mall。
 */
function stillInstalled(dshHome) {
    try {
        for (const dir of readdirSync(join(dshHome, 'profiles'))) {
            try {
                const pkg = JSON.parse(readFileSync(join(dshHome, 'profiles', dir, 'package.json'), 'utf8'));
                if ((pkg.dsh?.profile?.bundles ?? []).includes('dsh-mall'))
                    return true;
                if (pkg.dependencies !== undefined && Object.prototype.hasOwnProperty.call(pkg.dependencies, 'dsh-mall'))
                    return true;
            }
            catch { /* 跳过无法解析的 profile */ }
        }
    }
    catch {
        return true;
    }
    try {
        const reg = JSON.parse(readFileSync(join(dshHome, 'super-injector', 'registry.json'), 'utf8'));
        if (Array.isArray(reg) && reg.some((row) => typeof row?.name === 'string' && row.name.includes('dsh-mall')))
            return true;
    }
    catch { /* 无 registry 视为未注册 */ }
    return false;
}
export function apply(ctx, config) {
    ctx.inject(['webServer', 'tools'], (hostCtx) => {
        const host = hostCtx;
        const toolsCtx = hostCtx;
        const web = hostCtx;
        const resolved = {
            profile: config?.profile ?? argvProfile() ?? 'web',
            githubToken: config?.githubToken ?? process.env.DSHM_GITHUB_TOKEN ?? '',
            registryUrl: config?.registryUrl ?? process.env.DSH_STORE_REGISTRY_URL ?? '',
        };
        installMarketSettings(ctx, resolved);
        // find 工具：任意 agent 都可用（button 链接指向本进程 web 端口）。
        const webOrigin = () => 'http://127.0.0.1:' + String(web.webServer?.port ?? 3080);
        installFindTool(toolsCtx, resolved.profile, () => resolved.githubToken, webOrigin);
        host.effect?.(() => {
            const removeSkill = ensureSkill(resolved.profile);
            const disposeRoutes = mountMarketRoutes(host, resolved);
            // 自动一键更新：开关为开时进程启动即重排每日定时器。
            startAutoUpdate(resolved);
            // awesome 人工目录自动保持最新（启动拉取 + 24h 周期）。
            const disposeAwesomeRefresh = startAwesomeRefresh(resolved.profile);
            // 中文打标（tags.json 手动 LLM 产物）保持最新（启动拉取 + 24h 周期）。
            const disposeTagsRefresh = startTagsRefresh(resolved.profile);
            // 热度数据（downloads.json / star-history.json）保持最新——热度 v2 实测下载量与星动量。
            const disposeHotData = startHotData(resolved.profile);
            return () => {
                disposeRoutes();
                removeSkill();
                stopAutoUpdate();
                disposeAwesomeRefresh();
                disposeTagsRefresh();
                disposeHotData();
            };
        }, 'dsh-mall: http routes + skill + auto-update timer');
    });
}
