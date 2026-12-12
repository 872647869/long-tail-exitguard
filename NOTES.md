# ExitGuard — 待修清单（Key 到达、接真实数据时处理）

来自 2026-12-12 后台核查。Analyst Key 已于 2026-12-12 到达并实测
（Key 只存 `.env.local`，已 gitignore，勿写入任何文件/日志）。

- [x] walletPnl 缺 `?networks=solana` 参数 — 已补并实测：响应为
      `total_realized_pnl_usd` / `total_unrealized_pnl_usd`，无合计字段，
      解析器改为两项相加。
- [x] 原生 SOL 地址 `11111111111111111111111111111111` 跳过 pool/holder/trader
      检查，按账面价值全额可实现处理（真实钱包实测一致）。
- [x] balances 扫描限量+并行：全量扫描只做账面价值前 15 名 + 最多 10 个
      未定价持仓（真实钱包查到 50 个返回中 21 个未定价，不设上限会爆
      调用数），请求并发上限 10；其余持仓以 "Not scanned" 列出
      （只计账面价值，不计入可实现总额）。最坏 (15+10)×4=100 次调用。
- [x] token-info 不依赖 price_usd / fdv / total_reserve：实测 live 响应
      确实不带这三个字段，价格从 balances 推导。
- [x] `.env.example` 与 `env.example` 均已存在（占位符，无真 Key）。
- [x] live 响应形状实测并修解析器（2026-12-12）：
      balances 字段为 network/address/name/symbol/decimals/value_usd
      （非 fixture 的 token_* 拼写）；top_holders 为
      data.attributes.holders[]（amount/percentage/value）；
      top_traders 为 data.attributes.traders[]
      （realized/unrealized_pnl_usd、total_buy/sell_count、total_buy/sell_usd）；
      token info 的 mint/freeze authority 为 "yes"/"no" 字符串
      （"no" 此前会被误判为权限仍在，已修）。
- [x] 真实钱包全量扫描验证：公开长尾钱包
      DcgVuxrYHCZQUtLgYSddqL12FKYa2qnWcGGyb1H79thc 返回 50 个持仓，
      扫描 16 个（前 15 + 原生 SOL），账面 $369.92 → 可实现约 $291.12，
      11 个告警，无数值异常。
- [ ] README 提交前补 2–4 张截图（等真实数据，12-15 前）。
- Key 可用到 2026-12-31（Builder Kit 口径）。
