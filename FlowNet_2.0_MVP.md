# FlowNet 2.0 | Đặc tả MVP cho Stellar Testnet

**Bản 1.0 · 15/12/2026 · Dành cho product, kỹ sư và giám khảo Stellar Hacks Full Orbit**

> Ba công ty đã xác nhận 25.000 USDC công nợ. A chỉ sẵn sàng nạp 1.000. FlowNet đề xuất cấn trừ 23.000, trả ròng 1.000 cho C và chỉ rõ A còn nợ B 2.000. Mỗi bên xem và chấp thuận chính xác phần thay đổi của mình trước khi thực thi.

**Trạng thái.** Đây là đặc tả triển khai. Bộ Python đi kèm đã chạy cục bộ trên dữ liệu tổng hợp. Chưa có hợp đồng FlowNet triển khai, giao dịch Testnet, kết quả phí, khách hàng hay bằng chứng doanh nghiệp chấp nhận quy trình. Không dùng tiền thật.

## 1. Phạm vi và tiêu chí thành công

### 1.1 Người dùng đầu tiên

Thử nghiệm với một nhóm ba đơn vị quen biết, chẳng hạn agency, studio và nhà cung cấp dịch vụ thuê ngoài trong khu vực Đông Nam Á. Họ vừa mua vừa bán dịch vụ cho nhau, đã chấp nhận đơn vị tính USDC, có thể đối soát cùng kỳ và đồng ý bù trừ đa phương. Đây là giả thuyết cần phỏng vấn. Tránh chọn nhóm chỉ có một người mua và nhiều người bán độc lập nếu mục tiêu là tìm vòng công nợ.

| Vai trò | Hành động | Quyền bị giới hạn |
|---|---|---|
| Kế toán bên phải thu | Lập hóa đơn, kiểm tra đối tác, xem số còn lại | Không tự xác nhận thay con nợ |
| Bên phải trả | Xác nhận hóa đơn, cấp vốn, duyệt phương án | Chỉ khóa tiền của mình |
| Điều phối viên | Nhập dữ liệu, tính kế hoạch, gửi đề xuất, kích hoạt thực thi | Không sửa được kế hoạch đã duyệt, không giữ khóa doanh nghiệp |
| Người kiểm chứng | Tải dữ liệu mẫu, đối chiếu số học và giao dịch | Chỉ đọc, không cần kết nối ví |

MVP ánh xạ một doanh nghiệp tới một tài khoản G Stellar. Một người có thể đồng thời có khoản phải thu và phải trả. Chữ ký ví chứng minh quyền kiểm soát tài khoản. Danh tính pháp nhân, thẩm quyền ký và hiệu lực cấn trừ ngoài hệ thống cần được xác lập riêng khi thử nghiệm thực tế.

### 1.2 Việc phải làm được trong bản nộp

| ID | Mức | Kết quả nghiệm thu |
|---|---|---|
| F01 | P0 | Ba ví khác nhau tạo và xác nhận ba nghĩa vụ song phương. Đối tác thấy cùng mã băm tài liệu |
| F02 | P0 | Nhập CSV có xem trước, kiểm tra từng dòng, không tự gửi giao dịch |
| F03 | P0 | Nạp và rút đúng tài sản. Tiền khóa hiển thị riêng. Không cần backend để thu hồi sau hết hạn |
| F04 | P0 | Tính được cả năm mức vốn ở mục 2. Hiển thị từng hóa đơn trước và sau |
| F05 | P0 | Tất cả bên liên quan duyệt cùng một plan hash ở các thời điểm khác nhau, kể cả bên có số ròng bằng 0 |
| F06 | P0 | Một lời gọi quyết toán cả nhóm. Trạng thái hóa đơn và chuyển token cùng thành công hoặc cùng hoàn tác |
| F07 | P0 | Hủy, hết hạn, từ chối, thiếu vốn, tranh chấp và dữ liệu cũ đều có đường xử lý |
| F08 | P0 | Chạy hai nhóm độc lập. Nhóm lỗi không chặn nhóm còn lại. Xuất chứng từ và xác minh riêng từng nhóm |
| F09 | P0 | Demo không cần ví có nhãn mô phỏng. Chế độ Testnet chỉ báo thành công sau khi xác nhận từ mạng |
| F10 | P0 | Công khai cách chạy lại, mã nguồn, bản ghi kiểm thử, bằng chứng và hạn chế |
| F11 | P1 | Biểu đồ theo thời gian, nhiều kỳ, tải báo cáo theo doanh nghiệp, giao diện song ngữ |

**Ngoài phạm vi.** Mainnet, tiền pháp định, chuyển đổi tỷ giá, hỗ trợ nhiều token trong một nhóm, bảo lãnh thanh toán, cho vay, NFT, KYC, ZK, AI tự ký, xử lý tranh chấp pháp lý, tự động chọn phương án mới sau khi ký, tối ưu toàn cục trên nhiều nhóm và đa chữ ký doanh nghiệp. Không thu phí dịch vụ trong MVP. Có thể khảo sát phí thuê bao theo số nhóm đối soát, tránh đưa giả định doanh thu thành kết quả thị trường.

### 1.3 Quyết định sản phẩm quan trọng

- **Một contract Soroban, bốn module Rust** gồm invoices, vault, plans và settlement. Chia sẻ trạng thái, giảm số lần gọi chéo và đơn giản hóa kiểm tra tính nguyên tử. Chỉ gọi ngoài tới SAC đã cố định.
- **Phê duyệt chính xác từng kế hoạch.** Nạp tiền không cấp quyền cho solver tự chọn hóa đơn. Kế hoạch thay đổi sẽ có hash mới và cần duyệt lại. Giao dịch cuối do bất kỳ tài khoản nào trả phí và gọi sau khi đủ chữ ký phê duyệt đã lưu.
- **Có thể thanh toán một phần theo từng hóa đơn được đồng ý.** Người không đồng ý phải được loại trước khi tính lại. Không tự coi sự im lặng là đồng ý.
- **Không yêu cầu tất cả nhóm hoàn thành đồng thời.** Mỗi nhóm có tập hóa đơn, phê duyệt và giao dịch riêng. Giới hạn nguyên tử ở cấp nhóm.
- **Testnet công khai.** Chỉ dùng dữ liệu giả lập hoặc đã được phép công bố. Mã băm không che giấu ví, số tiền, thời điểm và quan hệ được đưa lên chuỗi.

## 2. Kịch bản chuẩn và cách đọc số liệu

Mã I1 là A nợ B 10.000, I2 là B nợ C 8.000, I3 là C nợ A 7.000. Tất cả đến hạn, cho phép chia nhỏ. B và C không nạp. Cột x là số được giảm trên từng hóa đơn. Đơn vị trong bảng là USDC.

| Vốn A | x1 | x2 | x3 | Tổng giảm nợ | Tiền nhận ròng | Dư I1, I2, I3 | Tỷ lệ |
|---:|---:|---:|---:|---:|---|---|---:|
| 0 | 7.000 | 7.000 | 7.000 | 21.000 | Không ai | 3.000, 1.000, 0 | 84% |
| 500 | 7.500 | 7.500 | 7.000 | 22.000 | C 500 | 2.500, 500, 0 | 88% |
| 1.000 | 8.000 | 8.000 | 7.000 | 23.000 | C 1.000 | 2.000, 0, 0 | 92% |
| 2.000 | 9.000 | 8.000 | 7.000 | 24.000 | B 1.000 và C 1.000 | 1.000, 0, 0 | 96% |
| 3.000 | 10.000 | 8.000 | 7.000 | 25.000 | B 2.000 và C 1.000 | 0, 0, 0 | 100% |

**Vì sao 23.000 là mức tối đa của ca 1.000?** A trả ròng x1 − x3 ≤ 1.000. Vì x3 ≤ 7.000 nên x1 ≤ 8.000. Cộng với x2 ≤ 8.000 và x3 ≤ 7.000 được cận trên 23.000. Phương án 8.000, 8.000, 7.000 đạt đúng cận đó. B phải duyệt dù không nhận token vì được xóa 8.000 phải trả và giảm 8.000 phải thu.

**Demo ít token.** Dùng 10, 8, 7 và nạp 1 USDC Testnet. Hiển thị 23/25, C nhận 1, I1 dư 2. Không nhân số liệu giao dịch lên 1.000 lần trên trang bằng chứng. Nếu không lấy được tài sản Circle, triển khai môi trường demo khác với mã FUSD, issuer và Contract ID riêng, gắn nhãn tài sản mô phỏng.

**Phân biệt chỉ số.** Giá trị hóa đơn giảm 23.000, vốn ròng dùng 1.000, tổng hai lượt chuyển SAC là 2.000 nếu tính cả nạp A → vault và chi vault → C. Phí XLM tính riêng. 92% là tỷ lệ công nợ được xử lý. Không quy ra 92% lợi nhuận, giảm phí hoặc vốn tiết kiệm. Mốc 25.000 là tổng mệnh giá chứ không nhất thiết là vốn khởi điểm để trả tuần tự.

## 3. Cấu hình Stellar đã đối chiếu

Các liên kết [S1]–[S16] nằm ở cuối tài liệu. Thông số cấu hình mạng phải kiểm tra lại lúc chạy. Không dùng các giá trị ví dụ của RPC làm dữ liệu trực tiếp.

| Thành phần | Giá trị dùng cho MVP | Nguồn |
|---|---|---|
| Passphrase | `Test SDF Network ; September 2015` | S1 |
| Network ID SHA-256 | `cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472` | S1 |
| RPC | https://soroban-testnet.stellar.org | S1 |
| Horizon | https://horizon-testnet.stellar.org | S1 |
| XLM thử nghiệm | Friendbot theo hướng dẫn mạng Stellar, chỉ cấp vốn tài khoản thử | S1 |
| Asset code | `USDC` | S2 |
| Issuer Circle Stellar Testnet | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | S2 |
| Đơn vị | 1 USDC = 10.000.000 đơn vị nguyên. Tối đa 7 số lẻ | S3 |
| Kiểu dữ liệu | Classic XDR signed i64, SAC dùng i128. Dùng checked arithmetic trong Rust, bigint trong TypeScript và chuỗi trong JSON | S3, S4 |
| Dự trữ tài khoản | Tài liệu ghi 0,5 XLM/base reserve, cơ sở 2 reserve và thêm 1 cho mỗi trustline thông thường. Đọc lại base reserve, subentries, sponsorship và liabilities | S5 |
| Giao dịch Soroban | Một operation mỗi transaction. Hàm settle có thể gọi SAC nhiều lần bên trong giới hạn tài nguyên | S6 |
| Phí | Inclusion fee + resource fee bằng XLM. Lưu fee bid, mô phỏng và phí cuối cùng riêng | S7 |
| Lưu trữ | Instance và Persistent có TTL, có thể lưu trữ lạnh và khôi phục. Temporary hết hạn mất dữ liệu | S8 |
| Công cụ | Rust stable hỗ trợ wasm32v1-none, mục tiêu yêu cầu ít nhất 1.84 và có thể cao hơn theo dependency | S9 |
| Mốc tương thích Protocol 30 | Rust SDK 30.0.0, CLI 30.0.1, JS SDK 17.4.0 theo bảng giao thức. Đây là mốc tra cứu, chưa xác nhận giao thức Testnet trực tiếp | S10 |
| Giới hạn | Chụp Network Limits qua Stellar Lab hoặc CLI ở từng lần benchmark. Không gán cố định số hóa đơn tối đa của mạng | S11 |

### 3.1 Khởi động bắt buộc

1. Gọi getHealth và getNetwork. So passphrase chính xác, kiểm tra protocolVersion, ledger gần nhất, khoảng dữ liệu lưu giữ. So network của ví. Nếu sai thì tắt mọi nút ghi.
2. Chọn SDK khớp protocol, khóa bằng Cargo.lock và package-lock.json. Lưu phiên bản CLI, Rust, Node, SDK và git SHA vào manifest. Không tự nâng SDK giữa các lượt đo.
3. Tạo Asset từ code và issuer, suy ra SAC bằng SDK với passphrase Testnet, ví dụ `new Asset(code, issuer).contractId(passphrase)` khi dùng SDK tương thích. Đối chiếu SAC đã triển khai, decimals = 7 và địa chỉ cấu hình của FlowNet. Dừng nếu không khớp. Không dùng issuer G làm contract C.
4. Tạo ví thử, nhận XLM và kiểm tra số dư khả dụng. Với ví G nhận USDC, kiểm tra trustline đúng issuer, quyền nhận, hạn mức còn trống và dự trữ. Hướng dẫn người dùng ký changeTrust riêng nếu cần. Không cấp quyền vô hạn theo mặc định.
5. Nạp USDC thử qua kênh hỗ trợ của Circle nếu có. Không coi Friendbot là faucet USDC. Kiểm tra chuyển thử lượng nhỏ trước khi chạy cả nhóm.
6. Lưu snapshot giới hạn CPU, memory, transaction bytes, số mục và byte đọc/ghi, kích thước sự kiện, TTL, phí, ledger và thời gian UTC. Theo dõi reset Testnet. Sau reset phải kiểm tra lại contract, số dư, ledger và đánh dấu bằng chứng cũ theo deployment epoch.

### 3.2 Cấu hình mẫu

```dotenv
APP_NETWORK=testnet
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
HORIZON_URL=https://horizon-testnet.stellar.org
ASSET_CODE=USDC
ASSET_ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
EXPECTED_SAC_ID=
FLOWNET_CONTRACT_ID=
DEPLOYMENT_EPOCH=
DATABASE_URL=
DEMO_MODE=local
```

Ô ID trống phải khóa chế độ ghi Testnet. Server giữ DATABASE_URL. Chỉ chuyển biến công khai cần thiết sang trình duyệt. Demo cục bộ và Testnet dùng kho dữ liệu, URL và màu nhãn khác nhau.
## 4. Kiến trúc và ranh giới tin cậy

| Thành phần | Lựa chọn đề xuất | Trách nhiệm |
|---|---|---|
| Web | React, Vite, TypeScript, Freighter, Stellar JS SDK | Hiển thị, dựng XDR, xác nhận thay đổi, ký trong ví |
| API | Node LTS, TypeScript, Fastify, PostgreSQL | Quyền truy cập tài liệu, nhập CSV, phối hợp và lịch sử |
| Solver | Python 3.12, worker nhỏ, không cần khóa | Tính phương án, trả số nguyên và lý do tồn dư |
| Contract | Rust, Soroban, một WASM | Xác thực, ghi dư nợ, khóa tiền, chuyển SAC, chống xử lý lặp |
| Indexer | Worker RPC có checkpoint | Khoanh vùng contract, đọc sự kiện, đối chiếu trạng thái và lưu bằng chứng |
| CLI độc lập | TypeScript, đọc JSON và RPC | Tính lại cân đối, hash, kiểm tra receipt, kiểm chứng khi web ngừng hoạt động |

Luồng đọc đi từ RPC tới indexer, PostgreSQL rồi giao diện. Luồng ghi đi từ giao diện tới mô phỏng, ví và RPC. Backend chỉ soạn đề xuất. Trước khi ký, web đọc trực tiếp thông tin mới nhất, đối chiếu network, contract, method, token, số tiền và bên nhận. Nếu giao diện và chain bất đồng thì ngừng ký, đồng bộ lại và giải thích thay đổi.

### 4.1 Cấu trúc mã nguồn mục tiêu

```text
apps/web/                   routes, wallet, XDR review, graph
apps/api/                   auth, import, plans, export
workers/indexer/            RPC cursor, reconciliation
services/solver/            integer model, fixtures, benchmarks
contracts/flownet/src/      lib, invoice, vault, plan, settlement, errors, events
packages/schema/            canonical XDR, generated bindings, test vectors
packages/verifier/          independent checks, RPC reader
scripts/                    setup, deploy, seed, run-demo, expire, withdraw
fixtures/                   synthetic only
evidence/<epoch>/<run>/     manifest, inputs, receipts, metrics
docs/                       architecture, limitations, interviews
```

### 4.2 Giới hạn ứng dụng đề xuất, chưa phải giới hạn mạng

Bắt đầu với tối đa 4 ví, 6 hóa đơn và 3 người nhận ròng mỗi nhóm. Thời gian duyệt mặc định 30 phút, tối thiểu 5 phút và tối đa 24 giờ kể từ propose. Đơn vị giây UTC theo ledger timestamp. Demo hết hạn ngắn dùng môi trường local có đồng hồ kiểm thử. Tối đa 1.000 dòng CSV để xem trước, chia trang và không dùng một lần gọi để ghi tất cả. Giới hạn 1.000.000 USDC/hóa đơn mẫu. Cấm giá trị âm, số mũ và ký pháp phân cách hàng nghìn trong CSV. Chỉ tăng giới hạn sau khi mô phỏng trường hợp có nhiều người nhận nhất và lưu kết quả. Mục tiêu vận hành là dùng nhiều nhất 80% mỗi giới hạn đo được, đây là biên an toàn do dự án chọn.

## 5. Mô hình dữ liệu và chuẩn ký

### 5.1 Trạng thái trên Soroban

| Key | Dữ liệu tối thiểu | Quy tắc |
|---|---|---|
| Config | schema_version, token, network_id, limits | Instance, đặt một lần lúc deploy, không đổi token |
| Invoice(id) | creditor, debtor, face, remaining, due_at, partial_ok, doc_commitment, version, status, lock_plan | Persistent, không xóa sau khi trả |
| Vault(owner) | available, locked | Persistent, mọi số dư không âm |
| TotalLiability | tổng available và locked toàn hệ thống | Persistent, cập nhật cùng nạp/rút/chi |
| Plan(hash) | proposer, nonce, sorted lines, members, net deltas, expires_at, approval bitmap, status | Persistent, nội dung bất biến. Bitmap và status nằm ngoài phần băm |
| Reservation(plan, owner) | amount, released | Có thể gộp vào Plan nếu đủ giới hạn. Mỗi bên chỉ khóa một lần |
| Receipt(hash) | settled_at, digest của kết quả, tổng giảm nợ, tổng tiền chuyển | Persistent, chống thực thi lại |

Dùng Address, BytesN<32>, i128 cho amount, u64 cho timestamp và version. Không lưu số dư dưới dạng số thực. Tổng hợp tính checked_add, checked_sub và kiểm tra giới hạn tài sản trước khi gọi SAC. Không lặp toàn bộ storage. Mọi vòng lặp phải có giới hạn theo nhóm. Người gửi trực tiếp token vào contract ngoài hàm deposit không được tự tạo quyền rút. Dư thừa phải hiện như chênh lệch riêng, không tự phân bổ.

### 5.2 Chuẩn định danh và chống nhầm dữ liệu

- Dùng SHA-256 trên XDR của một ScVal Vec có thứ tự cố định, không băm JSON tùy ý. Domain là ScVal Bytes UTF-8, hash là Bytes 32, ví là Address, flags là Bool. Chốt test vector Rust và TypeScript trước khi viết UI.
- Invoice ID = H([bytes("FN/INV/1"), network_id, contract, creditor, debtor, ref_digest]). ref_digest là SHA-256 của mã tham chiếu ASCII chuẩn hóa theo thỏa thuận hai bên, cắt khoảng trắng ngoài và chuyển thành chữ hoa. Từ chối mã rỗng, dùng regex [A-Z0-9._/-]{1,64}. Khóa duy nhất theo cặp ví và mã, không thay đổi ID khi sửa số tiền. Mã dễ đoán có thể bị dò, chỉ dùng dữ liệu thử.
- doc_commitment = SHA-256(salt 32 byte ngẫu nhiên || byte gốc của tài liệu). Hai bên nhận cùng file và salt qua kênh riêng. Với CSV không có PDF, dùng byte của bản ghi chuẩn hóa đã xuất cho cả hai. Không gửi file, tên doanh nghiệp hoặc salt lên chain.
- Plan hash = H([bytes("FN/PLAN/1"), network_id, contract, token, proposer, nonce32, expires_at_u64, lines]). Mỗi line = [invoice_id, expected_version_u64, applied_i128]. Xếp tăng dần theo byte invoice_id, cấm lặp và applied bằng 0. Thành viên, người nhận và số ròng do contract tính từ Invoice. Approved hash phải bao phủ toàn bộ lines và hạn. ID mới cho mỗi proposal, kể cả khi hết hạn rồi tạo lại.
- Chỉ cho phép phê duyệt khi web cũng tính ra đúng hash và phần thay đổi của ví. Hash chứng minh dữ liệu khớp, không chứng minh hóa đơn có thật hay chưa tài trợ tại hệ thống khác.

### 5.3 Vòng đời

| Đối tượng | Chuyển trạng thái hợp lệ |
|---|---|
| Invoice | Pending → Open khi debtor xác nhận, Pending → Rejected hoặc Cancelled, Open → Partial → Paid hoặc Open → Paid |
| Dispute | Open/Partial → Disputed nếu chưa khóa. Dừng lập plan. MVP chỉ đánh dấu, xử lý bên ngoài, không tự xóa nợ |
| Plan | Proposed → Approving → Ready → Settled. Trước Settled có thể Cancelled theo quy tắc hoặc Expired khi đến hạn |
| Vault | Available → Locked khi duyệt, Locked → Spent trong settle hoặc Locked → Available khi giải phóng. Rút Available về đúng ví chủ |

Mọi thay đổi nội dung nghiệp vụ invoice tăng version. Lock và unlock chỉ đổi lock_plan. Không cho sửa hóa đơn đã xác nhận. Nếu sai, chuyển tranh chấp và lập hồ sơ thay thế có tham chiếu, không tự đưa cả hai vào solver. Nếu đã khóa, bên tham gia gọi cancel trước rồi mới dispute. Giao dịch đã settle không thể đảo ngược trong MVP.

## 6. Đặc tả contract

Chữ ký dưới đây mô tả giao diện mục tiêu. Dùng constructor và binding từ WASM thực tế. Không đưa lệnh chuyển tiền tùy ý vào quyền quản trị.

| Hàm | Ai xác thực | Kiểm tra và cập nhật |
|---|---|---|
| __constructor(token, limits) | Theo quy trình deploy | Khởi tạo một lần, kiểm tra decimals và giới hạn biên dịch, ghi config |
| create_invoice(creditor, debtor, ref_digest, commitment, amount, due_at, partial_ok) | creditor | Hai ví khác nhau, amount hợp lệ, chưa có ID. Tạo Pending |
| respond_invoice(id, accept) | debtor từ storage | Pending, xác nhận hoặc từ chối toàn bộ điều khoản, tăng version |
| void_pending(id) | creditor | Chỉ Pending, không biến mất lịch sử |
| dispute(id, actor, reason_hash) | Một trong hai bên | Chưa khóa, chưa trả hết. Đánh dấu Disputed |
| deposit(owner, amount) | owner | SAC.transfer(owner, contract, amount), tăng available và liability cùng lần gọi |
| withdraw(owner, amount) | owner | amount ≤ available, giảm liability, chuyển đúng về owner. Không cần quyền coordinator |
| propose(proposer, nonce, lines, expires_at) | proposer là một thành viên | Kiểm tra đầu vào, tính net, tạo hash. Không khóa tiền hay hóa đơn trong bước này |
| approve(plan, actor) | actor thuộc thành viên | Đọc lại phiên bản và hạn. Khóa phần debit của actor. Đánh dấu chấp thuận, không duyệt trùng |
| cancel(plan, actor) | Bất kỳ thành viên nào trước settle | Hủy cả plan, hoàn mọi reservation và bỏ các lock thuộc plan |
| expire(plan) | Bất kỳ ai | Khi now ≥ expires_at, giải phóng theo cùng logic với cancel. Không cần server |
| settle(plan) | Bất kỳ người gửi trả phí | Đủ tất cả approval, Ready, còn hạn, kiểm tra lại và thực thi nguyên tử |
| get_config, get_invoice, get_vault, get_plan, get_receipt | Đọc công khai | Đọc từng key giới hạn, không duyệt toàn bộ mạng |

**Cơ chế khóa.** Không cho proposer khóa hóa đơn người khác. Khi người đầu tiên duyệt, chỉ khóa số dư của họ. Khi thu đủ approval, trong chính lần approve cuối cùng, kiểm tra lại toàn bộ version và lock, rồi mới đặt lock_plan trên mọi invoice và chuyển Ready. Hai proposal trùng hóa đơn có thể tồn tại, chỉ một plan đạt Ready trên cùng hóa đơn tại một thời điểm. Nếu lần duyệt cuối thất bại, thao tác đó hoàn tác. Các bên đã khóa tiền ở plan cũ có thể cancel ngay hoặc expire sau hạn. Đặt nút Cancel cạnh số dư bị khóa.

**Điều kiện duyệt.** Dùng require_auth() trên địa chỉ lấy từ storage hoặc xác minh tư cách trước khi gọi. Luôn ràng buộc plan hash và actor. Số tiền tối đa chính là debit của phương án cụ thể. Không có allowance chung cho solver. Bên ròng 0 và bên nhận cũng phải duyệt. Quy tắc P0 gồm đúng đối tác đã xác nhận, đến hạn, cho phép chia nhỏ, hạn phiên và tiền đủ. Các quy tắc phần trăm tối thiểu, phí và yêu cầu nhiều người duyệt để P1.

### 6.1 Quyết toán nguyên tử

```text
require plan.status == Ready and now < expiry and receipt absent
reload each invoice, validate lock, version, due date, status, asset and applied
rebuild participants and net debits from invoice lines
require approval set exactly covers participants
require sum(net) == 0 and sum(positive net) == sum(credits)
for each participant require reservation == max(net,0) and covered by locked
for each invoice subtract applied, increase version, set Partial or Paid, unlock
consume reservations, reduce TotalLiability by total positive net
mark Settled and write bounded receipt
for each net creditor transfer exact credit from contract via configured SAC
assert token.balance(contract) >= TotalLiability
emit settlement digest and totals
any error aborts the entire invocation including all transfers
```

Không trừ hai lần khi đã khóa. Với nhóm chỉ cấn trừ, tổng debit bằng 0 và không gọi transfer giá trị 0. Nếu chi SAC thất bại, plan vẫn Ready với tiền đang khóa như trước khi gọi. Người dùng có thể xử lý trustline và thử lại khi còn hạn, cancel hoặc expire. Phí mạng có thể vẫn phát sinh nếu giao dịch lỗi đã được ghi vào ledger.

### 6.2 Event và lỗi

Dùng topic ngắn theo loại và ID, dữ liệu có schema_version. Ví dụ InvCreated, InvAccepted, InvDisputed, Deposited, Withdrawn, Proposed, Approved, Ready, Cancelled, Expired, Settled. Chỉ phát số liệu thiết yếu. Giao dịch và ledger lấy từ RPC, không tự tạo hash trong contract. Chi tiết từng dòng phục dựng từ plan và ảnh chụp trước/sau.

| Nhóm lỗi dự án | Thông báo và cách xử lý |
|---|---|
| 100–109 InvalidAmount, WrongToken, Overflow | Hiển thị giá trị và giới hạn. Không làm tròn âm thầm |
| 110–119 DuplicateInvoice, Disputed, NotDue, PartialDenied | Đánh dấu đúng dòng. Loại hoặc lấy xác nhận mới |
| 120–129 StaleVersion, InvoiceLocked | Tải dữ liệu mới. Hủy plan lỗi nếu đã giữ tiền |
| 130–139 InsufficientAvailable, ReservationMismatch | Hiển thị thiếu bao nhiêu. Nạp thêm hoặc tính lại |
| 140–149 NotMember, AlreadyApproved, MissingApproval | Hiển thị ví và người còn thiếu. Không xin người dùng ký lại nếu đã duyệt |
| 150–159 Expired, AlreadySettled, NotReady, Cancelled | Mở receipt hoặc nút giải phóng. Không gửi lặp |
| 160–169 TooLarge, DuplicateLine, InvalidOrder, Unbalanced | Chặn proposal trước khi ký, báo chi tiết cho điều phối |
| Host, SAC, RPC | Giữ mã lỗi gốc, phân biệt thiếu trustline, thiếu phí, timeout, từ chối ký và lỗi tài nguyên |

### 6.3 TTL và khả năng lấy lại tiền

Lưu mọi khóa quyền sở hữu, dư nợ và chống xử lý lặp dưới dạng Persistent hoặc Instance. Không coi TTL là hạn nghiệp vụ. Dùng timestamp của ledger cho expiry và sequence ledger cho TTL. Theo dõi cả contract code, instance và keys còn dư. Chọn ngưỡng gia hạn từ network settings, mở rộng khi ghi/đọc liên quan và qua tác vụ định kỳ có giới hạn. Nếu dữ liệu bị archive, mô phỏng để chuẩn bị khôi phục tự động hoặc xử lý restore riêng theo RPC, rồi mô phỏng lại. Dữ liệu không đọc được phải hiển thị Unknown. Không mặc định dư nợ bằng 0. Cung cấp script expire và withdraw trực tiếp qua RPC với contract ID, plan hash và ví chủ, không cần API dự án. Không đảm bảo rút được nếu mạng, token hoặc trustline bị hạn chế.
## 7. Thuật toán và giới hạn

### 7.1 Bài toán

Mỗi cạnh e = (u, v) là u nợ v, dư r[e]. Xét các hóa đơn đã xác nhận, cùng tài sản, đến hạn tại snapshot, không tranh chấp, không khóa. Chỉ đưa hóa đơn cho phép chia nhỏ vào solver tham chiếu. Các hóa đơn full-only có thể được chọn thủ công với đúng toàn bộ dư và kiểm tra phương án riêng. Nếu loại chúng khỏi benchmark phải công bố tổng bị loại. Không tự chuyển full-only thành partial.

- x[e] là số giảm nợ nguyên, 0 ≤ x[e] ≤ r[e].
- d[i] = tổng x đi ra − tổng x đi vào. d[i] > 0 là phải trả, d[i] < 0 là được nhận.
- f[i] = min(available tại snapshot, ngân sách tự đặt trong phiên). Yêu cầu d[i] ≤ f[i]. Hạn cuối được thực thi qua phê duyệt số tiền cụ thể.
- Tối đa hóa G = Σx[e]. Trong các phương án cùng G, tối thiểu hóa L = Σmax(d[i],0). Không đánh đồng G với số lượng hóa đơn được tất toán.
- Sắp input theo invoice_id và ví theo byte chuẩn. Cố định phiên bản solver. Khi có nhiều nghiệm đồng hạng, cùng input phải cho cùng kết quả ở cùng phiên bản. Verifier kiểm tra giá trị mục tiêu và tính hợp lệ thay vì buộc mọi solver trả cùng vector.
- Không gọi propose nếu G = 0. Hiển thị lý do và các khoản còn thiếu. Mỗi hóa đơn không xuất hiện trong plan giữ nguyên dư nợ.

### 7.2 Cách giải tham chiếu trong bộ đi kèm

Thêm node H. Mỗi cạnh hóa đơn có sức chứa r và chi phí −M, với M = 1 + tổng f. Thêm H → i sức chứa f[i] chi phí 1 và i → H sức chứa tổng r chi phí 0. Bắt đầu luồng 0. Tìm chu trình chi phí âm trên đồ thị dư bằng Bellman–Ford và tăng luồng bằng dung lượng nhỏ nhất của chu trình. Dừng khi hết chu trình âm. Chi phí một đơn vị tăng G lớn hơn mọi chênh lệch vốn có thể có, nên đạt ưu tiên G rồi L. Bộ mẫu dùng số nguyên Python và giới hạn 10.000 vòng, vượt giới hạn phải báo lỗi. Không dùng kết quả chưa hội tụ để tuyên bố tối ưu.

Chương trình chỉ nhận đồ thị đã lọc. Chưa xử lý ví thật, XDR, phân quyền, TTL, hiệu năng quy mô lớn hay ràng buộc nguyên hóa đơn. Python dùng các đơn vị nguyên minh họa. Khi nối contract, tất cả input chuyển sang đơn vị 10^-7, JSON truyền chuỗi, giải mã thành int tại ranh giới. Không dùng float cho tiền. Không dùng solver để tự xác nhận chính nó.

### 7.3 Chia nhóm và xử lý thiếu vốn

1. Lấy snapshot ở ledger xác định nếu có thể. Nếu phải đọc nhiều ledger, lưu từng version và kiểm tra lại ngay trước đề xuất. Tách riêng khoản tranh chấp, chưa đến hạn, full-only và không đủ sự đồng thuận.
2. Tìm thành phần liên thông yếu trên đồ thị đủ điều kiện. Thành phần không chung ví và hóa đơn có thể chạy độc lập.
3. Với nhóm vượt giới hạn, yêu cầu người điều phối chọn một nhóm con có chủ đích. Hiển thị tổng mệnh giá bị để lại và chạy lại trên phần còn dư sau khi nhóm trước hoàn tất. Không cắt một vòng đã tính thành nhiều giao dịch rồi gọi đó là nguyên tử.
4. Thiếu vốn khác với thiếu đồng ý. Nếu A nạp 0 nhưng chấp thuận, vẫn có thể giảm nợ theo vòng. Nếu A không duyệt, bỏ các cạnh liên quan A khỏi proposal tiếp theo và tính từ đầu. Trong ví dụ ba bên, B → C có thể không trả được gì khi B không có vốn.
5. Khi plan cũ đã khóa tiền, hủy hoặc chờ hết hạn và giải phóng trước khi dùng lại ngân sách. Mọi thay đổi của lines hoặc expiry tạo hash mới. Không tái sử dụng chữ ký cũ.
6. Solver đề xuất theo mục tiêu tổng giá trị nên có thể ưu tiên hóa đơn lớn. Công khai hóa đơn bị bỏ qua, số kỳ chờ và lý do. Không tuyên bố công bằng theo tuổi nợ.

## 8. Các trang và luồng UX/UI

Giao diện mặc định tiếng Anh cho giám khảo. Tiền hiển thị theo locale với tooltip đủ 7 số lẻ. Không rút gọn số trong màn hình ký. Desktop dùng sidebar 224 px, nội dung tối đa 1.440 px. Mobile ưu tiên danh sách và cố định hành động chính ở dưới. Màu nền #F6F8FA, chữ #102A35, màu chính #006B60, cảnh báo #92400E, lỗi #B42318. Kết hợp nhãn và icon, không dựa riêng vào màu. Hỗ trợ bàn phím, bảng thay thế đồ thị và reduced motion.

| Route | Thành phần bắt buộc | Hành động và tiêu chí |
|---|---|---|
| / | Headline “How much debt can three businesses clear with 1 USDC?”, đồ thị 10/8/7 | Try simulation, Open testnet, Verify a settlement. Không có TVL, khách hàng hoặc giao dịch giả |
| /overview | Outstanding, Available, Locked, Net position, thời điểm đồng bộ | Tách vị thế ví hiện tại và tổng nhóm được phép xem. Chọn kỳ, lọc đối tác |
| /invoices | Tabs Payables, Receivables, Pending, Disputed. Bảng face, remaining, due, version, status | Create, import, inspect, accept, reject, dispute. Bên phát hành không duyệt thay con nợ |
| /network | Mũi tên từ con nợ tới chủ nợ, độ dày theo dư nợ, switch Before/After | Chọn node thấy phải thu, phải trả, ròng. Chọn cạnh thấy invoice ID, x và residual |
| /simulator | Slider ngân sách từng bên, ô nhập chính xác, danh sách khoản bị loại | Reset, compare, propose. Mọi thay đổi là preview, không tự gửi lệnh ví |
| /vault | Wallet USDC, XLM khả dụng, available, locked by plan, trustline | Nạp, rút, mở plan, expire. Chỉ cho rút số available. Xem phí riêng bằng XLM |
| /settlements | Danh sách nhóm, sơ đồ approvals, deadline ledger, lý do chưa sẵn sàng | Create plan, recompute, export. Hiển thị Partial riêng với Failed |
| /settlements/:hash | Hash, bên đề xuất, bảng Before/Apply/After, thay đổi từng ví, XDR rút gọn | Approve, cancel, settle, expire theo trạng thái. Hiển thị hash đầy đủ khi sao chép |
| /benchmark | Dataset, seed, thuật toán, G, L, tỷ lệ, wall time, môi trường | Tải CSV, input và log. Phân tách local và Testnet |
| /evidence | Manifest theo deployment, tx, ledger, commit, test, phỏng vấn được phép công bố | Mở Explorer, tải báo cáo, xem timestamp và giới hạn kiểm chứng |
| /verify | Nhập plan hash, tx hash hoặc tệp JSON mẫu | Hiện kết quả từng phép kiểm tra, nguồn bằng chứng, sai khác và phần chưa xác minh |

### 8.1 Màn hình phê duyệt mẫu của A

> You will lock 1.0000000 USDC. Your payable to B drops from 10 to 2. Your receivable from C drops from 7 to 0. C receives 1 USDC from the vault. Your approval applies only to this plan. Anyone can execute it once all parties approve and before expiry.

B thấy giảm 8 phải thu và 8 phải trả, không khóa tiền. C thấy mất khoản phải thu 8, giảm phải trả 7 và nhận 1. Trước khi ký phải thấy ví, asset issuer, contract, plan hash, thời hạn, phí ước tính và đường hủy. Nút Approve tắt nếu ví không khớp, dữ liệu cũ, thiếu trustline cần thiết hoặc không đủ tiền.

### 8.2 Trạng thái giao diện

Chưa kết nối → xem mô phỏng. Sai mạng → hướng dẫn đổi và kiểm tra lại. Đang dựng XDR → chỉ hiển thị ước tính. Chờ ví → cho phép từ chối. Đã gửi → lưu hash và cho phép đóng trang. Chưa rõ → tìm lại theo hash. Thành công → đọc receipt và cập nhật số dư. Không có RPC → giữ bản cuối với dấu thời gian, tắt ghi. Trống → có hành động tạo mẫu. Lỗi một nhóm → giữ kết quả các nhóm khác. Với màn hình 360, 768 và 1.440 px, số tiền, nút ký và thông báo rủi ro không bị cắt.

## 9. API, CSV và dữ liệu ngoài chuỗi

### 9.1 CSV tối thiểu

```csv
reference,debtor,creditor,amount,asset,due_at,partial_ok
INV-001,A,B,10.0000000,USDC,2026-12-14T00:00:00Z,true
INV-002,B,C,8.0000000,USDC,2026-12-14T00:00:00Z,true
INV-003,C,A,7.0000000,USDC,2026-12-14T00:00:00Z,true
```

A/B/C là bí danh chỉ có trong fixture. Testnet phải ánh xạ sang ví đã kiểm tra, yêu cầu xem lại sau ánh xạ. Đọc UTF-8, kiểm header và kiểu theo dòng, mã trùng trong file và trên chain, ngày UTC, cùng issuer, hai ví khác nhau. Báo lỗi theo số dòng và cho tải file lỗi. Preview không ghi lên chain. Chỉ ví creditor tạo hóa đơn thuộc mình. Mỗi create_invoice là giao dịch riêng. Hiển thị tiến độ, resume theo ID và không tạo trùng khi tải lại.

### 9.2 API mục tiêu

| Endpoint | Input chính | Kết quả |
|---|---|---|
| GET /v1/config | Không | network ID, token, contract, epoch, limits, trạng thái |
| POST /v1/import/preview | CSV và mapping | accepted[], duplicates[], errors[], digest |
| GET /v1/invoices | role, status, cursor | Bản chiếu có ledger, version và next_cursor |
| POST /v1/simulations | invoice IDs, budgets dạng chuỗi, snapshot | lines, debit/credit, residual, exclusions, solver_version, G, L |
| POST /v1/plans/prepare | simulation ID, proposer, nonce, expiry | canonical lines, plan hash, unsigned XDR và mức phí dự kiến |
| POST /v1/actions/prepare | action thuộc allowlist, actor, ID và tham số | XDR chưa ký, network, contract, thời gian hết hiệu lực |
| GET /v1/plans/:hash | hash | Trạng thái chain, approvals và receipt nếu có |
| GET /v1/transactions/:hash | tx hash | Trạng thái RPC hoặc snapshot có nhãn nguồn |
| GET /v1/evidence/:run | run ID | Manifest, checksum và dữ liệu công khai đã lọc |

API không nhận seed phrase hoặc secret key. Với dữ liệu riêng, triển khai đăng nhập bằng challenge ví có domain, nonce dùng một lần, network và thời hạn. Kiểm tra quyền theo tenant và membership của từng hồ sơ. Nếu chưa triển khai được xác thực này, chỉ cung cấp fixture công khai, xử lý CSV ở trình duyệt và không mở API tài liệu thật. Trả 400 dữ liệu sai, 403 sai tư cách, 409 version cũ, 422 không có phương án, 503 chưa đồng bộ. Mọi lỗi có code, message, request_id, retryable.

### 9.3 PostgreSQL

| Bảng | Khóa và trường cần thiết |
|---|---|
| deployments | epoch PK, network_id, contract_id, wasm_hash, asset, start_ledger |
| memberships | tenant_id + address, role, verified_at |
| invoice_docs | tenant_id + invoice_id, encrypted_uri, commitment, access_policy |
| invoice_projection | epoch + invoice_id, amount_raw, remaining_raw, status, version, ledger |
| plans | epoch + plan_hash, snapshot, lines, approvals, state, expiry |
| vault_projection | epoch + owner, available_raw, locked_raw, ledger |
| transactions | epoch + tx_hash, status, ledger, result_xdr, fee_charged |
| events | epoch + tx_hash + event_index, ledger, type, payload, cursor |
| checkpoints | epoch + stream, cursor, last_complete_ledger |
| runs | run_id, dataset_hash, seed, toolchain, git_sha, evidence_uri |

Dùng NUMERIC(39,0) cho số nguyên i128 kèm kiểm tra miền. JSON không truyền number cho tiền. Ràng buộc unique theo epoch. Cập nhật event, projection và checkpoint trong một DB transaction. Xử lý lại cùng cursor không nhân đôi số dư. Nếu thiếu đoạn lịch sử, đánh dấu gap và tái dựng từ trạng thái hợp đồng cùng manifest, không tự tạo event.

## 10. Gửi giao dịch và lưu bằng chứng

1. Đọc account sequence, passphrase, ledger, version và trạng thái. Xếp hàng giao dịch theo ví để tránh dùng lại sequence. Chọn time bounds ngắn, không vượt expiry cho approve/settle.
2. Dựng một invocation. simulateTransaction lấy resource footprint, auth, minResourceFee, chi phí và lỗi [S12]. Nếu lỗi, không mở ví. Mô phỏng thành công không đảm bảo giao dịch thật thành công.
3. Assemble theo SDK. Xem lại toàn bộ lời gọi và chuyển token. Ví ký trên đúng mạng. Không thay đổi XDR sau ký. Lưu hash cục bộ trước khi gửi.
4. sendTransaction [S13]. PENDING hoặc DUPLICATE → theo dõi hash. TRY_AGAIN_LATER → kiểm tra trạng thái và sequence trước khi gửi lại cùng envelope còn hiệu lực. ERROR → giải mã lỗi, chỉ dựng XDR mới khi cần và phải ký lại.
5. getTransaction [S14]. Poll 1, 2, 4 rồi tối đa 5 giây mỗi lần. Sau 60 giây hiển thị Unconfirmed và cho tiếp tục tra cứu. NOT_FOUND có thể do chưa thấy hoặc ngoài cửa sổ. Không tự tạo giao dịch thanh toán khác. SUCCESS → lấy ledger, meta, phí và receipt. FAILED → đọc kết quả và kiểm tra số dư.
6. Indexer getEvents [S15] theo contract và cursor. getHealth cung cấp khoảng ledger còn đọc được. Mặc định tài liệu ghi 120.960 ledger, xấp xỉ 7 ngày, có thể thay đổi theo nhà cung cấp. Lưu ngay bằng chứng trong mỗi lượt. Không đợi đến ngày nộp.
7. Chỉ ghi VERIFIED_ONCHAIN khi đúng mạng, đúng contract, tx thành công, plan digest, receipt, số dư trước/sau và chuyển token khớp. Thiếu dữ liệu lịch sử thì báo PARTIAL hoặc ARCHIVE_ONLY. Tệp tự lưu chỉ chứng minh tính nhất quán cục bộ khi thiếu đối chiếu từ mạng.
## 11. Benchmark có thể tái lập

### 11.1 Kết quả đã chạy cục bộ

Giải nén ZIP, mở thư mục chứa solver.py và chạy bằng Python 3.12. Không cần cài thư viện, ví hay RPC.

```bash
python3 solver.py
python3 -m unittest -v
python3 compare.py
```

Trong repo này, solver.py và test_solver.py nằm ở thư mục gốc; demo.json, demo-results.jsonl, tests.log, compare.py và comparison.csv nằm ở tools/reference/. Lệnh tương ứng: `python3 solver.py`, `python3 test_solver.py`, `python3 tools/reference/compare.py`.

- demo.json chứa 5 mức vốn và 1 ca thu nhỏ. demo-results.jsonl là output cục bộ. tests.log ghi 3 phương thức test. Một phương thức sinh 1.000 đồ thị với seed 20261215, 4 ví, 1–5 cạnh, dư mỗi cạnh 1–3 đơn vị, vốn mỗi ví 0–3, đối chiếu (G, −L) với duyệt toàn bộ phương án. Phương thức khác kiểm tra ca demo và dữ liệu sai. Đây là kiểm thử solver, chưa kiểm thử Soroban.
- compare.py tạo comparison.csv với 4 phương pháp trên 6 đầu vào. Thứ tự hóa đơn và số tiền đầu kỳ giống nhau. Thanh toán tuần tự cho phép trả một phần và tái dùng tiền nhận ngay, lặp tới khi không chuyển được nữa. Phương pháp song phương cấn trừ từng cặp trước rồi trả tuần tự. Phương pháp toàn bộ hoặc dừng chỉ thực thi khi đủ toàn bộ vốn ròng. Đây là chính sách so sánh đơn giản, không đại diện cho mọi thuật toán netting hay Cycles.
- Cột payment_volume_excluding_deposits cộng giá trị các lượt chi, loại tiền nạp. Với adaptive, đây là tổng tiền trả ra từ vault. Với tuần tự, đây là tổng các lượt chuyển giữa các bên. Cột net_debit_total là tổng vị thế phải trả ròng sau khi thực hiện, có thể khác vốn cần có ban đầu.

| Ca A có 1.000 | Giảm nợ | Dư nợ | Tổng lượt chi theo giá trị, chưa tính nạp |
|---|---:|---:|---:|
| Tuần tự, tái sử dụng tiền | 23.000 | 2.000 | 23.000 |
| Song phương rồi tuần tự | 23.000 | 2.000 | 23.000 |
| Toàn bộ hoặc dừng | 0 | 25.000 | 0 |
| FlowNet tham chiếu | 23.000 | 2.000 | 1.000 |

**Kết luận có thể bảo vệ.** Với ca này, luân chuyển tuần tự cũng giảm được 23.000. FlowNet giảm tổng giá trị phải chuyển, cho phép đồng bộ thay đổi và có thể cấn trừ 21.000 ngay cả khi vốn bằng 0 nếu đủ đồng ý. Khi chưa đo toàn bộ lượt ký, tạo hóa đơn, nạp, duyệt, settle và rút, không tuyên bố tiết kiệm phí, thời gian hoặc số giao dịch. Một hệ thống kế toán tập trung đáng tin cậy có thể làm số học tương tự. Giá trị Stellar cần chứng minh là quyền duyệt riêng và khả năng thực thi, đối chiếu cùng một trạng thái giữa các tổ chức.

### 11.2 Benchmark mở rộng cần làm

- Sinh các bộ 3/3, 10/50, 50/500, 100/1.000 và 500/5.000 ví/hóa đơn, riêng off-chain. Có đồ thị không vòng, vòng dày, hình sao, chuỗi dài, hai nhóm độc lập, một bên tập trung phần lớn nghĩa vụ. Cho phép nhiều hóa đơn khác mã cùng cặp.
- Mỗi topology chạy cùng seed, 0/25/50/75/100% nghĩa vụ ròng dương ban đầu, làm tròn xuống đơn vị nguyên. Thêm trường hợp duy nhất một ví thiếu tiền. Tách thiếu vốn khỏi không đồng ý. Nếu mọi vị thế ròng bằng 0, ghi rõ đây là ca không cần vốn.
- Đo G, L, dư, số invoice trả hết, tỷ lệ theo tổng đủ điều kiện và tổng nhập, tổng tiền thực chuyển, thời gian p50/p95, bộ nhớ và timeout. Tách warm-up, công bố số lần chạy, máy, seed, caps và phiên bản. Lưu cả ca lỗi. Solver mẫu có thể chậm với dữ liệu lớn, cần timeout và trạng thái INCOMPLETE. Không ngoại suy hiệu năng từ test nhỏ.
- Trên Stellar chỉ đo nhóm thực sự vừa giới hạn. Đếm đầy đủ giao dịch chuẩn bị và quyết toán, thời gian chờ người duyệt và độ trễ mạng riêng. Ghi CPU, đọc/ghi, phí XLM thực tế. So sánh với cùng quy trình đồng ý và cùng tập hóa đơn. Muốn so với Cycles cần triển khai tương thích hoặc chạy đúng mã có phiên bản công khai [C1].

## 12. Ma trận kiểm thử nghiệm thu

Mọi ca bên dưới khởi tạo là **chưa chạy trên Testnet**. Reset fixture, alias và mã tham chiếu giữa các lượt. Các ca cố tình sai nên bắt đầu trong test Rust hoặc mô phỏng. Không tạo tx hash giả cho lỗi bị chặn trước khi gửi.

| Mã | Thao tác | Điều kiện đạt |
|---|---|---|
| T01 | Tạo INV-001 hai lần, khác hoa thường | Cùng ID, lần hai từ chối |
| T02 | Người thứ ba xác nhận thay con nợ | Không thay đổi trạng thái |
| T03 | Đổi file sau khi gửi | Web phát hiện commitment khác, không duyệt |
| T04 | Nhập 0, âm, 8 số lẻ, vượt cap, self-invoice | Lỗi đúng trường trước khi ký và contract chặn dữ liệu sai tương ứng |
| T05 | Nhập 0.0000001 và 1.0000000 | Thành 1 và 10.000.000 đơn vị nguyên, round trip chính xác |
| T06 | Ví sai mạng, sai issuer hoặc thiếu trustline | Hướng dẫn khắc phục, không báo thành công |
| T07 | Nạp 1, khóa 1 rồi rút 1 | Rút bị từ chối. Sau cancel rút được 1 |
| T08 | B duyệt khi net bằng 0 | Có approval, không có chuyển token của B |
| T09 | Gọi settle khi thiếu B | Không thay đổi hóa đơn và không chi tiền |
| T10 | Dùng ca 10/8/7, A nạp 1 | I1 dư 2, hai hóa đơn Paid, C nhận 1 |
| T11 | Cùng ca với vốn bằng 0 | Giảm 21, dư 3/1/0, không chuyển SAC |
| T12 | A nạp 3 | B nhận 2, C nhận 1, mọi hóa đơn Paid |
| T13 | Không đồng ý hoặc hóa đơn tranh chấp | Không được lập plan với dòng không đủ điều kiện |
| T14 | Hai plan dùng cùng invoice | Chỉ một plan giữ lock. Version cũ không thể settle |
| T15 | Duyệt hai lần hoặc settle lại | Không khóa, chi hoặc ghi giảm lần hai |
| T16 | Ledger ngay trước, bằng, sau expiry | Chỉ thời điểm trước hạn được settle. Đến hạn cho phép expire |
| T17 | Receiver không thể nhận token lúc chi | Toàn nhóm hoàn tác, không mất reservation. Kiểm tra bằng test tích hợp phù hợp |
| T18 | Hai nhóm A/B/C và D/E độc lập, D/E chưa duyệt | A/B/C hoàn thành, D/E giữ nguyên |
| T19 | API ngừng sau khi khóa | CLI trực tiếp cancel hoặc expire đúng điều kiện, rút về ví chủ |
| T20 | RPC timeout sau gửi | Tìm lại hash cũ, không nộp khoản chi mới |
| T21 | Chạy lại indexer từ cursor trước | Không trùng event, số dư bằng RPC |
| T22 | Key bị archive ở môi trường kiểm thử | Khôi phục, đọc đúng trạng thái, không tạo lại hóa đơn |
| T23 | Nguyên hóa đơn nhưng áp dụng một phần, chưa đến hạn, lặp ID | Mỗi trường hợp bị từ chối |
| T24 | Đổi hash, mạng hoặc số tiền trong gói chứng từ mẫu | Verifier nêu đúng trường sai |
| T25 | Giới hạn số dòng và vượt một dòng | Đúng biên qua nếu đủ tài nguyên, quá biên bị chặn |
| T26 | Chuyển trực tiếp vào SAC ngoài deposit | Không tăng available cho người bất kỳ, báo chênh lệch |
| T27 | A nạp 3, chỉ duyệt dùng 1 | Sau settle còn 2 available, chỉ trừ 1 |
| T28 | Phê duyệt đồng thời với cancel | Trạng thái cuối hợp lệ theo thứ tự ledger, không khóa sót hoặc chi trùng |

**Bất biến sau từng hành động.** 0 ≤ remaining ≤ face. Tổng áp dụng lịch sử + remaining = face từng hóa đơn. Σd = 0. Tiền khóa của một ví bằng tổng reservation đang hoạt động. Available và locked không âm. Σ(available + locked) = TotalLiability ≤ balance SAC của contract. Đếm deposit, withdrawal và payout riêng. Mọi invoice Paid có dư 0. Không có receipt thứ hai cho cùng plan. Không dùng mock_all_auth làm bằng chứng duy nhất cho luồng quyền. Viết test thực có kiểm tra cây authorization và trường hợp sai actor.

**Mục tiêu Testnet.** Chạy 3 lượt độc lập cho 10 kịch bản đại diện từ T07–T20, gồm đủ vốn, vốn bằng 0, thiếu vốn, thiếu duyệt, hủy, hết hạn, nhóm độc lập, xử lý lặp, lỗi nhận và phục hồi. Ghi rõ số ca, số giao dịch, số lỗi chỉ ở simulation, số lượt thành công và thất bại. Không coi 30 kịch bản là 30 giao dịch thành công.

## 13. Gói chứng cứ và verifier

Mỗi run chứa manifest.json, invoices.json, plan.json, approvals.json, before.json, after.json, tx.json, events.jsonl, metrics.csv, verification.json và SHA256SUMS. Mỗi tệp ghi rõ synthetic hoặc consented và cấp độ chia sẻ. Chỉ xuất dữ liệu mẫu công khai. Không đóng gói khóa, salt thật, hợp đồng thương mại hay token truy cập.

Manifest tối thiểu gồm schema_version, run_id, epoch, UTC, network_id, protocol, contract_id, wasm_sha256, git_sha, token, decimals, seed, solver_version, settings_digest, plan_hash, tx_hashes, ledger_range và source. Trường thiếu dùng null và ghi lý do. Verifier độc lập cần:

1. Tính checksum và dựng lại hash XDR. Đọc nghĩa vụ và phân bổ từ dữ liệu thô.
2. Tính độc lập G, L, net, residual, so quyền, hạn và số dư. Không chỉ gọi lại solve.
3. Đối chiếu từng giao dịch duyệt, đúng contract và plan. Phân biệt metadata giao dịch trước/sau với balance đọc ở thời điểm muộn có thể đã thay đổi.
4. Đọc receipt, ledger và SAC transfer, kiểm tra đúng người nhận. Trường hợp vốn 0 phải xác nhận không phát sinh chi.
5. Trả kết quả cho từng kiểm tra, bằng chứng còn thiếu và mã thoát. 0 đạt phạm vi yêu cầu, 1 sai dữ liệu, 2 không đủ bằng chứng. Chế độ local chỉ được ghi VERIFIED_LOCAL. Dữ liệu hết cửa sổ phải nói rõ, không gắn nhãn on-chain đầy đủ.
6. Nếu tối ưu chưa kiểm chứng, ghi OPTIMALITY_UNCHECKED. Với ca nhỏ dùng duyệt exhaustive hoặc cận trên toán học. Không có cơ chế chứng minh tối ưu bắt buộc trong contract.

## 14. Kiểm chứng thị trường

Phỏng vấn 5–10 người có quyền hoặc kinh nghiệm đối soát. Đây là mục tiêu nghiên cứu, chưa có phản hồi. Hỏi về lần đối soát gần nhất trước khi giới thiệu giải pháp.

- Trong 30 ngày gần nhất có bao nhiêu đối tác vừa mua vừa bán? Các khoản có cùng kỳ hạn và đồng tiền không?
- Khi bên mua trả muộn, doanh nghiệp đã xử lý thế nào? Tốn bao nhiêu lượt chuyển, thời gian và phí?
- Đã dùng đối soát Excel, ERP hoặc ngân hàng chưa? Trường hợp nào không thể bù trừ hiện nay?
- Ai phải duyệt khi giảm một phần khoản phải thu? Có được chấp nhận bên trả ròng khác với bên ghi trên hóa đơn không?
- Có dùng stablecoin hay chỉ nhận tiền ngân hàng? Có chấp nhận nạp trước, lộ đồ thị và thao tác ký riêng không?
- Sau khi dùng thử, yêu cầu họ tự nêu khoản còn nợ, người nhận cuối và cách hủy. Ghi số bước, thời gian, điểm vướng và có muốn thử kỳ tới hay không.

Mẫu ghi nhận gồm mã ẩn danh, vai trò, ngành, ngày, đồng ý chia sẻ, quy trình cũ, rào cản, kết quả sử dụng và thay đổi sản phẩm. Mục tiêu ra quyết định nội bộ là tìm ít nhất một nhóm ba bên sẵn sàng thử với dữ liệu ẩn danh. Nếu không tìm được vòng, công nợ cùng kỳ hoặc đồng thuận, báo cáo giới hạn và thử nhóm mới. Không dùng phỏng vấn giả lập làm bằng chứng.

## 15. Kế hoạch triển khai đến hạn nộp

Theo [trang cuộc thi](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) đã kiểm tra trước đó, mốc đóng là 03:00 ngày 30/12/2026 giờ Việt Nam. Đối chiếu countdown DoraHacks khi nộp. Mục tiêu nội bộ là hoàn tất trước 20:00 ngày 29/12. Chỉ công bố công việc và commit đúng giai đoạn theo [thể lệ](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules).

| Ngày tháng 12 | Việc chính | Cổng nghiệm thu |
|---|---|---|
| 15–16 | Toolchain, ví thử, SAC, schema, dữ liệu, liên hệ phỏng vấn | Chuyển thử, xác minh asset, chạy solver |
| 17–19 | Invoice, vault, auth, TTL, deposit và withdraw | Test số dư, sai actor, hoàn tiền và schema |
| 20–21 | Plan, approval, settle, cancel, expire, receipt | Hoàn thành 10/8/7 trên mạng thử nếu đủ token |
| 22–23 | Web, wallet, simulator, CSV, indexer | Toàn luồng ba ví, reload không mất trạng thái |
| 24–25 | Verifier, mô phỏng thiếu vốn, hai nhóm, benchmark | Xác minh độc lập một run và phát hiện dữ liệu sai |
| 26–27 | Chạy ma trận, đánh giá người dùng, sửa lỗi | Xuất log, ghi mọi ca chưa chạy, đo phí thật |
| 28 | README, demo, thử clone sạch và chạy lại | Người khác thực hiện theo một hướng dẫn |
| 29 | Kiểm tra link, đóng băng commit, lưu bằng chứng và nộp | Đối chiếu bản deploy, git SHA và receipt |

Nếu thiếu thời gian, giảm số nhóm, đồ thị động, báo cáo nâng cao và trang phụ. Giữ nguyên kiểm soát quyền, đường hủy và rút vốn, số học, bằng chứng và nhãn mô phỏng.

### Demo 150 giây

- 0–20 giây. Ba hóa đơn và câu hỏi có thể xử lý bao nhiêu khi A chỉ có 1.
- 20–45 giây. Kéo vốn từ 0 tới 1 rồi 3, hiển thị dư và người nhận. Cho thấy trả tuần tự cũng giảm 23 nếu tái dùng tiền.
- 45–85 giây. Mở Testnet, chỉ rõ các lượt duyệt trước của A và B, ký lượt cuối của C rồi gọi settle. Không ghép giao dịch cũ thành live.
- 85–110 giây. Mở receipt, cho thấy C nhận 1 và A còn nợ B 2. Mở nhóm thứ hai chưa đủ duyệt.
- 110–135 giây. Chạy verifier và thử bản chứng từ mẫu sai.
- 135–150 giây. Nêu phạm vi, số lượt thực sự đã chạy, giới hạn và câu hỏi thị trường còn mở.

## 16. Chỉ dẫn giao cho AI Coding

> Đọc toàn bộ FlowNet_2.0_MVP.md và kiểm tra repository hiện tại trước khi sửa. Xây P0 theo từng lát cắt chạy được. Bắt đầu từ ca 10/8/7, đối chiếu solver.py và viết golden vectors Rust/TypeScript. Dùng một Soroban contract có bốn module. Hoàn thành deposit → approve → cancel → withdraw trước phần quyết toán. Sau đó triển khai settle, receipt, verifier độc lập và giao diện. Kiểm tra công cụ theo network thực tế, giữ lockfile, không dùng khóa thật, không tạo số liệu giả. Đặt demo cục bộ riêng Testnet. Với mỗi mốc, chạy test phù hợp, ghi lệnh, kết quả, file thay đổi, dữ liệu cần cung cấp và giới hạn. Nếu thiếu Testnet credentials, tiếp tục công việc local và đánh dấu chưa triển khai mạng. Không đánh dấu hoàn thành chỉ vì giao diện hiển thị. Không mở Mainnet.

**Definition of Done.** Mỗi F01–F10 có link tới test hoặc bằng chứng cụ thể, có trạng thái PASS, FAIL, BLOCKED hoặc NOT_RUN. GitHub công khai có README giải thích người dùng, cách chạy local bằng một lệnh sau setup, cấu hình, cách kiểm chứng theo ID, địa chỉ deploy thực và các phần mô phỏng. Không gọi bản thử nghiệm là hệ thống đã được kiểm toán.

## 17. Nguồn kỹ thuật

Tra cứu ngày 15/12/2026. S1–S18 là tài liệu nhà cung cấp. Quy mô batch, thời hạn, UI, thuật toán, chỉ tiêu test và kiến trúc là lựa chọn của dự án.

- S1 [Explore Mainnet, Testnet & Futurenet: Roles, Use Cases & Connectivity](https://developers.stellar.org/docs/networks)
- S2 [USDC contract addresses - Circle Docs](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- S3 [Assets on Stellar: Explore Trustlines, Smart Contract Integration & More](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets)
- S4 [Use Issued Assets in Smart Contracts with the Stellar Asset Contract (SAC)](https://developers.stellar.org/docs/tokens/stellar-asset-contract)
- S5 [Understanding Lumens, The Native Currency of the Network](https://developers.stellar.org/docs/learn/fundamentals/lumens)
- S6 [Operations & Transactions: How Blockchain Actions Are Executed](https://developers.stellar.org/docs/learn/fundamentals/transactions/operations-and-transactions)
- S7 [Understanding Fees, Resource Limits, and Metering for Transactions](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering)
- S8 [Smart contract state archival.](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival)
- S9 [Set Up and Configure Your Environment for Writing Smart Contracts](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup)
- S10 [Software Versions](https://developers.stellar.org/docs/networks/software-versions)
- S11 [Resource Limits & Fees](https://developers.stellar.org/docs/networks/resource-limits-fees)
- S12 [simulateTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction)
- S13 [sendTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/sendTransaction)
- S14 [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)
- S15 [getEvents](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents)
- S16 [Authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization)
- S17 [getNetwork](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getNetwork)
- S18 [Stellar Developer Docs](https://developers.stellar.org/docs)
- C1 [Cycles – Obligation-Clearing Algorithm Design 101](https://www.cycles.money/blog/obligation-clearing-algorithm-design-101)
- C2 [Cycles Protocol whitepaper](https://www.cycles.money/whitepaper.pdf)

Bù trừ đa phương và bù trừ một phần đã có tiền lệ. Luận điểm cần kiểm chứng của FlowNet nằm ở việc cho từng SME duyệt đúng phần quyền lợi thay đổi, có cơ chế lấy lại tiền và đối chiếu từng phương án trên Stellar.
