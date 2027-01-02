# 时间会计同步服务 · 第一阶段（候选，尚未部署）

单用户、快照级手动同步；没有云端自动合并、后台同步或计时移交。使用 Python 标准库与 SQLite，无额外 Python 包。服务器和旧 Obsidian 同步服务完全独立；不使用 9000 或 8888。生产必须通过可信 HTTPS 反向代理，禁止直接暴露 HTTP API。

## 部署前检查

- 确认 127.0.0.1:8787 未被占用，Docker/Compose 正常；核对 Docker 版本安全更新、宿主机防火墙和云安全组（尤其 Docker 旧版 loopback 发布限制）。不要变更已有服务。
- 确定独立、可信的 HTTPS 服务地址（若使用中国大陆服务器域名，核对备案和接入条件）。现有 GitHub Pages 网站保持原地址，避免浏览器 origin 变化导致原本地数据不可见。
- 配置仅 HTTPS 入口的反向代理到 `http://127.0.0.1:8787`。请求体上限 32 MiB，合理超时（例如 180 秒）与请求速率限制。保留 Authorization、Origin、If-Match、If-None-Match、ETag；不要额外设置宽泛 CORS，不缓存同步接口，不记录请求正文或访问令牌。所有外部访问均经认证（healthz 无敏感信息）。
- 不在云助手对话或聊天中回显令牌；令牌由服务器生成、保存在权限 600 的 .env，用户应通过受控方式在设备输入。

## 推荐：独立 Docker HTTPS 入口（无自有域名、公网 IPv4）

在确认 IP 确为固定公网 IPv4、80/443 空闲、云安全组获准开放 80/443、ACME 公网可达后，使用 `compose.https.yaml` 和配套脚本。无需升级宿主机 Python（生成令牌只用 Python 3.6+ 标准库），不部署宿主机 nginx，不改变现有 9000/8888 等服务。此清单针对新部署；如已有同步数据卷，先核对项目名和备份，不直接切换部署方式。

将经批准的候选分支放在 `/opt/time-accounting-sync`（后续 systemd 单元采用这个路径），从 `sync-server` 目录执行：

```sh
# 用实际公网 IPv4 替换 PUBLIC_IPV4；如有 ACME 联系邮箱，可作为第三个参数。
./deploy-ip.sh install PUBLIC_IPV4
docker compose -p focus-plan-sync -f compose.https.yaml ps
```

脚本生成一次令牌、启动独立代理和服务、先用 Let's Encrypt staging 验证 HTTP-01，再申请短期生产 IP 证书并按真实信任链检查 HTTPS。默认没有 ACME 账户联系邮箱；可在初次部署时提供。Certbot 5.4+ webroot 支持 IP 证书（[官方说明](https://letsencrypt.org/2026/03/11/shorter-certs-certbot/)）；证书约 160 小时有效（[官方说明](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability/)）。HTTP 入口仅 ACME 路径，只有 nginx 映射到宿主机 80/443，8787 完全不映射。所有真实业务数据经可信 HTTPS 和认证；切勿将令牌输出至云助手或聊天。

证书签发并验证后，安装自动续签单元（必须成功启用才可发布正式客户端）：

```sh
install -m 644 systemd/focus-plan-sync-renew.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now focus-plan-sync-renew.timer
systemctl start focus-plan-sync-renew.service
systemctl status focus-plan-sync-renew.service --no-pager
systemctl list-timers focus-plan-sync-renew.timer --all
```

续签失败会进入 systemd failed 状态及日志，需要额外配置主动告警并验证实际投递；建议另外从外部监控 HTTPS 证书剩余有效期（少于 72 小时报警）和服务可用性。不要把定时器启动成功当作续签成功。首次部署从外部网络验证 TLS/IP SAN/有效期、HTTP 非 ACME 路径返回 404、无令牌 API 返回 401、不允许的 Origin 返回 403，并核对 8787 无宿主机监听和现有服务不受影响。只有真实 HTTPS、续签及客户端验证后才发布。镜像拉取失败时停止并报告，不擅自替换源。

### Docker Hub 不可达时：离线镜像包

测试分支的 `.github/workflows/sync-offline-images.yml` 可在 GitHub Actions 上从官方 Docker Hub 拉取 linux/amd64 镜像，构建同步服务，用实际 Docker 检查本地镜像启动，再导出一次性制品（镜像包、SHA256SUMS、构建来源记录）。该工作流不发布网站、不开设额外云资源；镜像包必须在工作流成功后下载，保留期 7 天。

目标 ECS 需确认 `uname -m` 为 `x86_64`。上传并解压外层下载 ZIP 到安全临时目录，确认 SHA256SUMS、provenance.txt 中提交号和当前候选提交完全一致，再执行：

```sh
sha256sum -c SHA256SUMS
docker load -i focus-plan-sync-linux-amd64.tar.gz
```

核验已导入镜像的架构、ID、构建提交与 provenance.txt 一致。更新服务器候选代码时保留现有 .env 和 proxy-runtime；不要重建令牌或删除数据卷。随后在 `sync-server` 目录运行：

```sh
FOCUS_SYNC_OFFLINE=1 bash deploy-ip.sh install PUBLIC_IPV4
```

脚本使用镜像包里的预构建服务，通过 `--no-build --pull never` 启动；离线标记保留到续签。Certbot 仍需访问 Let's Encrypt，公网 ACME 验证及生产证书仍要成功。后续更新镜像需重新构建离线包，不能假设镜像自动升级。

本机尚未运行 Docker，因此生产清单、镜像拉取、nginx 实际配置解析、证书签发、续签及公网联通仍须在目标机器验证。

## 另一种方式：已有 HTTPS 代理的获准部署

```sh
umask 077
test ! -e .env && python3 -c 'import secrets; print("FOCUS_SYNC_TOKEN="+secrets.token_urlsafe(32)); print("FOCUS_SYNC_ORIGINS=https://ajimidebug.github.io")' > .env
chmod 600 .env
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8787/healthz
```

如果 .env 已经存在，不使用上述生成命令覆盖旧令牌。部署前先验证实际镜像拉取、端口、安全组；不要自动配置镜像加速器，不开放公网 8787。Docker 这里采用 127.0.0.1 映射，容器非 root、只读根文件系统，独立卷保存数据库，384 MiB 内存上限。执行验证后通过反向代理检查真实 HTTPS 和允许/拒绝来源；不要向公开代理传真实数据。

当前执行环境未安装 Docker，因此容器的实际构建及服务器运行检查仍待完成。

## 客户端构建和连接

```sh
FOCUS_SYNC_ORIGIN=https://your-verified-sync-origin.example npm run build
```

地址是唯一完整 origin（不带路径/末尾斜杠）。打包器只对它放行 CSP，普通构建不增加外部连接权限。不得把令牌放在构建环境、仓库或 URL 中。正式发布需要把真实地址接入发布构建并验证线上 manifest。

进入设置 → 数据与同步，输入令牌（本次页面内有效），测试连接，检查同步，然后根据预览明确选择上传/应用云端。下载会重新打开应用，在启动自动结算之前验证并应用。下载前结束所有计时（包括已暂停但尚未结束的会话）、休息和小时计划。设备间正常切换建议先上传、后检查并下载；发生冲突先导出双方备份，不默认选任何一方。

## 云端数据与备份

- 当前及最近 19 个前版本（共 20 份），每份不超过 32 MiB；历史可下载为兼容完整备份。服务器控制版本号和条件写入，重复发送同一内容不新增版本。
- SQLite 保留历史不是异地备份；服务器故障可能同时丢失这些版本。使用 SQLite backup API（不要直接复制运行中的 SQLite 主文件，WAL 可能含最新记录），定期下载到独立位置，验证可恢复。不要使用 `docker compose down -v` 删除卷。
- 本地同步前完整备份保留最近一份，设置页可下载；旧照片不因同步删除；独立恢复入口也可导出最近一份。云端历史导出的文件不包含设备本地设置，若通过旧版人工恢复入口导入，先独立保存本机设置与完整备份。
- 全量快照临时上限 32 MiB，超限拒绝上传；实际数据规模未知，后续根据实测引入图片内容寻址或增量同步。未实现记录级合并、自动同步、长期凭据保存、跨设备计时接续。
- 日志、前端构建及云快照不含服务令牌。业务数据会传至用户服务器；服务器 SQLite 未加应用层端到端加密，需靠宿主机权限、HTTPS、数据卷和独立备份保障安全。

## 本地测试（无真实服务器、无用户数据）

从仓库根目录运行：

```sh
python3 -m unittest discover -s sync-server -p 'test_*.py' -v
node --test test/sync-{core,store,plan}.test.cjs
FOCUS_SYNC_ORIGIN=http://127.0.0.1:8787 FOCUS_SYNC_TEST=1 npm run build
node test/sync-manual.integration.cjs
npm run verify  # 重建默认、未连接的候选；不要发布 loopback 测试产物
```

只有显式测试标志允许 loopback HTTP。浏览器测试使用两个隔离的数据存储与临时 SQLite 数据库。若测试环境没有 Playwright 浏览器，可用 `FOCUS_CHROMIUM=/path/to/chromium` 指定兼容 Chromium；不要混同正式 Playwright CI 验证。

## 独立客户端联调（仅测试）

预览构建：FOCUS_SYNC_PREVIEW=1 npm run build。独立 HTTPS IP 页面 /client-test/ 只连接自己的网站 origin，禁止在正式 GitHub Pages origin 初始化。常规 release 验证拒绝预览构建。只使用测试记录，禁止导入真实备份。

将验证后的预览静态包解包至 sync-server/client-preview-assets/。经授权运行 bash client-preview.sh enable。短暂重建 sync/proxy 容器，仅用本地镜像，原数据卷 focus-plan-sync_data 不挂载，使用独立 focus-plan-sync_preview-data，来源限制改为预览 HTTPS IP。原正式令牌、证书、续签服务、端口及现有其他服务均不变。预览单独生成权限 600 的 proxy-runtime/.preview-token，仅由用户在自己的服务器终端查看并输入测试页；不要回显到聊天。预览期间不重新运行 install。

联调完成运行 bash client-preview.sh disable，恢复原 TLS、原数据卷、原来源限制，测试卷保留，不自动删除任何数据。正式发布需另行批准。

### 175.28.1 暂停计时兼容升级（原令牌保留）

正式预览已关闭且原 HTTPS 离线服务正常时，将仓库更新到经验证的 175.28.1 提交（保留 .env 与 proxy-runtime），运行 `bash upgrade-paused.sh`。
该脚本使用当前运行的本地 sync 镜像作为基础，不拉取镜像、不安装依赖；检查原卷及工作区，构建并测试候选，仅将 sync 容器重新创建。升级前使用 SQLite 在线备份，在原保护卷保留备份文件；原令牌、原数据、证书、续签、代理、其他服务和端口不动。HTTPS 健康接口出现 `pausedSessions:true` 才算成功，失败回滚原镜像。旧客户端仍可读取服务状态，但不能应用含暂停记录的快照，其他设备须更新客户端后再同步。不得把暂停记录强行转换为已结束来绕开验证。

### 175.28.2 旧版休息档案兼容升级

更新到经验证的 175.28.2 提交后再次运行 `bash upgrade-paused.sh`。脚本复用既有本地镜像、生产卷、凭据和 HTTPS，健康门禁现在要求 `pausedSessions:true` 和 `legacyRestArchive:true`；无需安装或下载其他镜像。旧版 `memoRest` 仅作为档案保留，未结束的历史区间不当作正在休息，不修改其内容。其他设备应更新客户端后再同步。
