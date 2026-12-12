# ExitGuard — 待修清单（Key 到达、接真实数据时处理）

来自 2026-12-12 后台核查。2026-12-12 已在 fixture/demo 模式下修完前五条，
Key 到达后仍需实测验证（见下）。

- [x] walletPnl 缺 `?networks=solana` 参数 — 已补；响应结构仍未实测，Key 到后验证。
- [x] 原生 SOL 地址 `11111111111111111111111111111111` 跳过 pool/holder/trader
      检查，按账面价值全额可实现处理（demo fixture 已含原生 SOL 持仓）。
- [x] balances 扫描限量+并行：全量扫描只做账面价值前 15 名 + 全部未定价
      持仓（原生 SOL 不耗调用），请求并发上限 5；其余持仓以 "Not scanned"
      列出（只计账面价值，不计入可实现总额）。
- [x] token-info 不依赖 price_usd / fdv / total_reserve：缺失时降级为 null，
      价格改从 balances 推导（MOONCAT fixture 已去掉这三个字段验证）。
- [x] `.env.example` 与 `env.example` 均已存在（占位符，无真 Key）。
- [ ] README 提交前补 2–4 张截图（等真实数据，12-15 前）。
- Key 可用到 2026-12-31（Builder Kit 口径）。Key 已申请、未到达；
  到达后验证：balances 价值字段名、PnL 响应结构、top_traders 字段、
  token info 是否真带 mint/freeze authority（不带则改 Solana RPC 兜底）。
