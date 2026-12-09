# 本项目 E2E

先读同目录 `E2E_GUIDE.md` 的通用命令、API、安全和恢复规则。整套 `test/e2e/` 均由项目维护；只记录项目补充约定和当前测试计划。

## 项目补充约定（按需）

只记录通用指南未覆盖、已经实际确认且后续编写或复跑用例仍有价值的项目事实，例如：

- 各页面真实稳定的 `readyText`、特殊路由或主路径必达结果节点。
- 必须准备的测试数据、账号状态、持久态基线及可安全恢复方式。
- 本项目允许的随机结果集合、特殊控件语义或已确认的预览限制。
- 有副作用的入口、授权前提和本项目明确要求保留的状态。

没有特例时保留"无"。不要复制通用规则，不写一次性命令、临时故障、单次运行结论、未验证猜测、凭证或真实个人数据。

- **Feed 卡 readyText**：卡片选择态固定显示 `今天吃的是什么？`，用作 `page.open('feed', { readyText })` 的就绪信号。宿主标题 `生成今日下饭搭子` 不在卡片文本中（由宿主渲染），不能用 `toContainAllText` 断言。
- **卡片控件 ariaLabel 生效**：OpenCard/Lynx 中 `View` 的驼峰 `ariaLabel` 被识别为控件名，可用 `getByRole('button', { name })` 精确匹配。落地页（WebView/Taro H5）中 `ariaLabel` 不生效，控件名为子 `Text` 文本拼接，需用 `exact:false` 部分匹配。
- **落地页海报 Canvas**：Canvas 2D 的 `useCanvas2D` hook 在页面加载时由 `useReady` 自动初始化；条件渲染的画布必须始终渲染在海报态，否则 `canvasInitFailed` 为 true 时画布不挂载导致永久失败。海报态用 `initCanvas()` 从 phase useEffect 重试。
- **图片审核流程（审核驳回修复）**：用户拍照/上传餐照后，前端读 base64（真机：`Taro.getFileSystemManager().readFile`，OpenCard 真机 fs 不可用时自动降级 `Network.uploadFile` multipart 直传 `/api/meal/audit-image-upload`；H5/预览：`Taro.chooseImage` 返回 blob/data 路径 → XHR+`FileReader.readAsDataURL` 读 base64；路径本身是 data URL 时直接取 base64），POST `/api/meal/audit-image`（JSON `image_data`），服务端调 `censorImage`（`ma.openapi.pictureDetectV2`）送审，凭证用代理注入的 `x-dy-delegatetoken`（`Authorization: Bearer` 兜底）。**乐观展示**：选完立即 `setPhotoPath(path)` 展示本地图，并读 base64 转 `data:image/jpeg;base64,` data URL 作为渲染兜底（真机本地路径可能无法直接渲染），审核异步；仅明确命中 `hit=true`（风险）时清空 photoPath 并提示"图片存在风险，请重新上传"，其余读取/审核失败静默保留展示，不提示失败。**餐照预览横幅**：上传后以全宽横幅（小档 50px、中档弹性至 160px）替代原角落 44×44 缩略图，右下角「换张餐照」徽标可重选；审核进行中左下角显示「图片正在加载中」、通过后显示「已通过内容安全检测」；已上传时收起入口合规提示以让出纵向空间。**文案约定（用户指定）**：所有非风险失败一律中性文案 `图片审核中`（横幅状态徽标）或 `图片正在加载中`（落地页占位），禁止出现"读取失败 / 照片加载失败 / 审核未完成"等失败措辞；横幅徽标避免"正在加载"字样以免被预览判定为 loading 态。**预览模拟器跨源隔离限制（实测）**：业务逻辑层 `window.top.frames` 访问抛错、`frameElement` 为 null，业务代码无法遍历到渲染层 DOM，故在渲染层注入透明 `<input type=file>` 覆盖拍照区的方案不可行；`Taro.chooseImage`（H5 内部实现）本身可用——卡片侧 PCSDK `choose-file` 注入实测成功（横幅显示「换张餐照」），落地页侧 `Taro.chooseImage` 在 PCSDK 下 `FILE_CHOOSER_TIMEOUT`（真实浏览器可正常弹框），E2E 无法自动化落地页上传，沿用手工验证。
- **随机结果集合**：换搭子后 15 种组合方向文案为固定枚举，断言用 `waitForAnyText([...15个方向])`。

## 当前测试计划

| 状态 / 入口 | 用例文件与名称 | 前置状态 | 操作后特有结果 | 副作用 | 截图 | 当前状态 / 未验证原因 |
| --- | --- | --- | --- | --- | --- | --- |
| Feed 选择态首屏与卡内主交互 | tests/meal-matcher.e2e.mjs · 卡内主路径：选择菜品心情并生成下饭报告 | 375×812 外层 | 选择夜宵炸鸡+想放空解压 → 深夜治愈泡面番/95；中档同状态；换搭子后更新；重新选返回选择态；上传餐照后出现大图预览横幅 | 无 | 01-select / 02-result-small / 03-result-medium / 04-reroll / 05-photo-banner | ✅ 功能通过 + 视觉通过 |
| 小卡 343×300 初始态与结果 | 同上（同用例覆盖） | 343×300 卡槽 | 选择态内容在框内、结果态指数与按钮可辨 | 无 | 01-select / 02-result-small | ✅ 通过 |
| 较高卡 370×442 同状态对照 | 同上（同用例覆盖） | 370×442 卡槽 | 内容完整、图文比例合理 | 无 | 03-result-medium | ✅ 通过 |
| 宿主 CTA → 落地页 | tests/meal-matcher.e2e.mjs · 宿主 CTA → 落地页：查看完整报告 | Feed 就绪 | follow 看完整报告 → pages/index/index，落地页显示标题与菜品选择 | 无 | 10-feed-for-cta / 11-landing-ready | ✅ 功能通过 + 视觉通过 |
| 落地页输入 → 报告 → 换搭子 → 海报 | tests/meal-matcher.e2e.mjs · 落地页主路径：输入菜品心情并生成完整报告 | 落地页就绪 | 家常小炒+想看剧情烧脑 → 剧情长剧/76；换搭子后更新；生成配餐海报 Canvas 绘制正常；返回报告 | 无 | 20-input / 21-report / 22-poster | ✅ 功能通过 + 视觉通过 |

按页面和状态列出计划验证的入口，包括非 `<button>` 元素；已实现用例填写文件与名称，尚未执行或受阻项填写当前状态和原因。不要自动遍历盲点，也不要写"所有按钮通过"。承接测试先记录业务约定的触发点：答完再跳转时检查完成态结果和目标内容；只有明确要求中途续答才检查中途题号或选中项，不能仅因中途回到首页或首题判为缺陷。

新状态主路径与已有持久态恢复分开列出；前提不符标 blocked，不以提前 return 通过。CTA 一行须对应实际 `follow` 和目标页断言，独立 open 的 smoke 不算该链路覆盖。

非首轮只更新受影响的行：已有覆盖且预期不变就复用，预期变化就同步改对应脚本，新增行为或缺陷修复才补最小用例；只跑受影响 Case，可见变化标出需要重看的关键图，影响不明时才全量。

需求或页面变化时更新当前测试计划；执行后更新"当前状态 / 未验证原因"，不追加历史流水账。确认无预览可观察影响而跳过 E2E 的依据写在本轮交付，不沉淀为项目长期规则。完整执行历史、JSON、截图与 session 保留在 `/workspace/tmp/pcsdk-e2e/<run-id>/`。
