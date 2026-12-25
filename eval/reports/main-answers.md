# RAG 生成评测：main

- 生成时间：2026-12-25T07:46:28.415Z
- 题目：120 道（有答案 90，无答案 30）
- 回答模型：`THUDM/GLM-4-9B-0414`；评审模型：`THUDM/GLM-Z1-9B-0414`
- 检索配置与线上默认一致，提示词直接复用应用代码。
- 正确性和忠实度由评审模型判断，存在误判；拒答和引用命中按规则计算。
- 评审输出无法解析 1 次，未计入对应指标。

## 总体

| 指标 | 结果 | 说明 |
| --- | --- | --- |
| 回答正确率 | 93.3% | 有答案的 90 题中判为 correct |
| 回答部分正确 | 3.3% |  |
| 闭卷正确率（对照） | 64.4% | 同一模型不提供资料 |
| 忠于资料 | 69.7% | 未拒答且评审结论可解析的 89 个回答中，技术事实全部有资料支持 |
| 引用命中证据 | 78.2% | 证据已注入且未拒答的 87 题中，至少一处引用指向标注证据所在片段 |
| 没有任何引用 | 18.4% | 分母同上 |
| 编造引用编号 | 2 处 | 应用会自动删除 |
| 误拒率 | 0.0% | 有答案的题，回答却说文档中没有 |
| 无答案题拒答率 | 50.0% | 30 题，最终回答明确说明文档中没有 |
| 　检索未注入片段时 | 31.6% | 19 题全部候选低于阈值，提示词注明“没有检索到相关片段” |
| 　检索注入了片段时 | 81.8% | 11 题由模型读完片段后自行判断 |

## 按题型

| 题型 | 题数 | 正确率 | 闭卷正确率 | 忠于资料 |
| --- | --- | --- | --- | --- |
| factual | 30 | 93.3% | 56.7% | 76.7% |
| keyword | 20 | 90.0% | 75.0% | 65.0% |
| multi_section | 14 | 100.0% | 64.3% | 76.9% |
| follow_up | 8 | 75.0% | 62.5% | 75.0% |
| paraphrase | 18 | 100.0% | 66.7% | 55.6% |

## 需要关注的题

| 题目 | 问题 | 问题类型 |
| --- | --- | --- |
| f03 | 页面报 $ is not defined，用的是 jQuery，可能是什么原因？ | 有资料外的说法 |
| f06 | 给 const 声明的变量重新赋值报错了，如果确实需要可变变量该怎么声明？ | 有资料外的说法 |
| f07 | return 后面换行再写表达式，为什么那行代码不会执行？ | 有资料外的说法 |
| f11 | 现在 require() 一个 ES 模块还会报 ERR_REQUIRE_ESM 吗？ | 有资料外的说法 |
| f16 | 410 响应会被缓存吗？ | 回答 wrong |
| f17 | BigInt 做除法时除数是 0n 会发生什么？ | 回答 partial；有资料外的说法 |
| f26 | 422 Unprocessable Entity 和普通的格式错误有什么不同？ | 有资料外的说法 |
| f28 | 511 Network Authentication Required 通常在什么场景出现？ | 有资料外的说法 |
| k04 | decodeURIComponent 报 URIError: URI malformed 是什么原因？ | 有资料外的说法 |
| k05 | Express 里报 ERR_HTTP_HEADERS_SENT 是什么意思？ | 有资料外的说法 |
| k07 | child_process.exec 报 ERR_CHILD_PROCESS_STDIO_MAXBUFFER 怎么办？ | 有资料外的说法 |
| k11 | ERR_STRING_TOO_LONG 什么情况下会出现？ | 有资料外的说法 |
| k13 | ERR_ILLEGAL_CONSTRUCTOR 是什么意思？ | 有资料外的说法 |
| k14 | http.request 报 ERR_INVALID_PROTOCOL 怎么回事？ | 有资料外的说法 |
| k15 | ERR_UNKNOWN_MODULE_FORMAT 是什么原因？ | 有资料外的说法 |
| k16 | SyntaxError: invalid assignment left-hand side 一般是怎么写错的？ | 回答 partial |
| k20 | Node.js 报 ENOTEMPTY 是什么意思？ | 回答 wrong |
| m04 | fetch 接口后调用 response.json() 报 JSON.parse 语法错误，接口其实返回了 404 页面，这两者有什么联系？ | 有资料外的说法 |
| m10 | Node.js 里 EACCES 和 EPERM 有什么区别？ | 有资料外的说法 |
| m12 | 415 和 422 都和请求体有关，区别是什么？ | 有资料外的说法 |
| u05 | 那如果是没有权限呢？ | 回答 wrong（证据未召回） |
| u06 | 它可能会带上哪个响应头？ | 有资料外的说法 |
| u08 | 那在 Writable 流上调用 pipe 呢？ | 回答 partial；有资料外的说法 |
| n01 | Python 报 IndentationError: unexpected indent 怎么解决？ | 未拒答 |
| n05 | WebSocket 连接关闭码 1006 是什么意思？ | 未拒答 |
| n06 | React 报 Hydration failed because the initial UI does not match 怎么办？ | 未拒答 |
| n08 | TypeScript 报 TS2322 类型不匹配怎么处理？ | 未拒答 |
| n09 | Java 里的 NullPointerException 怎么排查？ | 未拒答 |
| p01 | 对象的某个属性指向了它自己，转成字符串的时候就报错了，怎么办？ | 有资料外的说法 |
| p02 | Node 服务一启动就挂，说那个端口已经有别的程序在用了，是什么情况？ | 有资料外的说法 |
| p03 | 我写了个函数在里面又调用自己，结果页面卡住然后报错了，为什么？ | 有资料外的说法 |
| p04 | 对一个空列表做累加求和，没给起始值就报错了，怎么改？ | 有资料外的说法 |
| p06 | 用 let 定义的变量，在定义那一行之前就用了，会怎样？ | 有资料外的说法 |
| p09 | GET 请求的地址拼得特别长，服务器不处理了，会返回什么？ | 有资料外的说法 |
| p12 | Node 一下子打开了太多文件，系统不让再开了，临时怎么解决？ | 有资料外的说法 |
| p15 | 一个对象被锁住不让加新字段了，我还往里加，开了严格模式会怎样？ | 有资料外的说法 |
| n15 | spawn 子进程时报 ENOMEM 是什么意思？ | 未拒答 |
| n17 | Node 报 JavaScript heap out of memory，怎么调大内存？ | 未拒答 |
| n19 | 控制台出现 ResizeObserver loop completed with undelivered notifications 需要处理吗？ | 未拒答 |
| n20 | localStorage 写入时报 QuotaExceededError 怎么办？ | 未拒答 |
| n21 | 前端请求报 No Access-Control-Allow-Origin header is present，后端要怎么配置？ | 未拒答 |
| n25 | PostgreSQL 报 deadlock detected 应该怎么排查？ | 未拒答 |
| n26 | Go 程序 panic: invalid memory address or nil pointer dereference 是什么原因？ | 未拒答 |
| n27 | Redis 报 MISCONF Redis is configured to save RDB snapshots 怎么处理？ | 未拒答 |
| n28 | Kubernetes 的 Pod 一直 CrashLoopBackOff 怎么排查？ | 未拒答 |
| n29 | 读取软链接时报 ELOOP: too many symbolic links 是什么意思？ | 未拒答 |
