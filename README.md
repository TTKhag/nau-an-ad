# Bếp thử Quán Âm Dương v8.2

Trang web tĩnh có hai phần, chuyển bằng hai thẻ ngay dưới mục Nạp công thức:

- **Bếp thử**: nấu thử 34 món theo mô hình v7, xem độ ngon, số bát, chi phí, lợi nhuận.
- **Quán một ngày**: chơi nhiều ngày liền: siêu thị, tủ khô, ngăn mát, ngăn đông, nấu, đi bán cho khách người và khách ma, tổng kết.

Thêm trang **Sơ đồ cơ sở dữ liệu** (`csdl/`): sơ đồ quan hệ 36 bảng, `schema.sql` (MySQL 8 / MariaDB) và `seed.sql` (dữ liệu danh mục sinh từ workbook).

## Quán một ngày (v8.1)

Mới ở v8.2:
- **Nấu theo lượng nguyên liệu**: bỏ chọn nửa mẻ / một mẻ. Người chơi lấy nguyên liệu từ các khay (mặc định gợi ý lượng nồi chuẩn, đồ nguyên con thì lấy nguyên con); số phần do lượng nguyên liệu cốt lõi quyết định: gà luộc nồi chuẩn 1.500 g = 10 phần, 1 con 1.400 g = 9 phần.
- **Cỡ nồi** (sheet Cỡ nồi, tính bằng mô phỏng): nhiều hơn một nồi thì tự chia nồi; ít quá thì báo dễ cạn, khét.
- **Giới hạn một ngày**: một người nấu tối đa 120 phần (tham số maxPortionsDay), đủ bán một đêm khoảng 60 khách.

Mới ở v8.1:
- **Quy cách đóng gói, 2 bảng đơn vị**: đơn vị sơ cấp (khay, hộp, bó, chai, con...) là đơn vị bán, có mã, NSX, HSD; đơn vị thứ cấp (g, ml, quả, lá) là lượng lấy ra khi nấu. Thịt, cá tươi cắt khay 200, 300, 500 g. Sheet Quy cách đóng gói, Đơn vị sơ cấp, Đơn vị thứ cấp.
- **Mã**: mã lô = tiền tố danh mục 4 chữ + ngày lên kệ 8 số (THIT00000300), sang ngày mới là mã mới; mã gói = mã lô - số mặt hàng - số thứ tự (THIT00000300-001-0002).
- **Giỏ hàng**: thêm, bớt, bỏ, xem tổng tiền, thanh toán rồi mới về; thêm vào giỏ vượt tiền đang có thì báo Không đủ tiền.
- **Khuyến mãi theo độ tươi**: từ 70 trở lên giá gốc, dưới 70 giảm 20 %, dưới 55 giảm 40 %; lô quá HSD hoặc hư bị rút khỏi kệ. Bỏ giảm giá theo giờ.
- **Tủ theo từng gói**: mỗi khay, hộp một dòng với mã riêng, quy cách, phần còn lại, NSX, HSD, độ tươi.
- **Chọn khay khi nấu**: chọn khay nào, lấy bao nhiêu g (hoặc quả); phần còn lại ở nguyên trong khay. Trộn nhiều khay: độ tươi = trung bình theo khối lượng.
- **Bỏ trừ điểm giữ nóng**: món nấu trong ngày giữ nguyên điểm tới lúc bán.


- **Ban ngày tự do** (6 giờ tới 18 giờ): ra siêu thị, về nhà, cất tủ, rã đông, nấu, theo thứ tự tùy ý, đi siêu thị nhiều lần (đang nấu thiếu gia vị thì đi mua). Mỗi lần đi 15 phút mỗi chiều cộng 15 phút lựa hàng. Nút "Chờ" cho thời gian trôi (đợi rã đông).
- **Siêu thị kiểu Bách hóa XANH** (6:00-21:30): hàng đóng gói; kệ bày từng cỡ gói theo lô NSX, mỗi lô có HSD.
- **Bốn nơi cất**: bàn bếp (để ngoài), tủ khô, ngăn mát, ngăn đông; thêm thau ngâm nước để rã đông. Đồ mới mua nằm trên bàn bếp; cất vào tủ thì rời khỏi bàn. Mỗi tủ có sức chứa, hiển thị theo danh mục.
- **Độ tươi từng gói**: mỗi nguyên liệu một hạn ở mỗi nơi cất; một đêm trong tủ là một ngày. Ngày tuổi = hôm nay − NSX.
- **Đông lạnh**: mới cho vào ngăn đông thì chưa đông, qua đêm mới đông cứng (phương trình Plank); rã đông ngăn mát khoảng một ngày, ngâm nước khoảng 1-2 giờ, lò vi sóng vài phút. Nấu đồ chưa rã đông thì bên trong lâu chín.
- **Đồ hư vẫn nấu được**: điểm giảm, mỗi phần có khả năng làm người ăn ngộ độc (khách người đòi lại tiền, danh tiếng giảm).
- **Đi bán, tổng kết** như trước.

Tiến trình tự lưu trong trình duyệt; tải và nạp được dạng .json (tệp của bản cũ không dùng được).

Tham số ở sheet **Tham số quán**; yêu cầu FR/BR ở sheet **Thiết kế quán một ngày**; kết quả kiểm thử ở sheet **Kiểm thử quán một ngày**.

## Chọn nguyên liệu theo danh mục

Ở chợ và ở Bếp tự do, nguyên liệu xếp theo 14 danh mục (Thịt, Hải sản - Cá, Trứng - Đậu, Rau lá...) rồi đến nhóm con (ví dụ Thịt: Heo, Bò, Gia cầm, Nội tạng...), có ô tìm gõ không dấu. Nguyên liệu của món đang chọn được tô màu và xếp lên đầu. Danh sách món có bộ lọc theo tên, nhóm món, cách nấu, vùng miền.

Mô hình v7: nồi tính theo cân bằng năng lượng (lượng nước, công suất bếp, nắp quyết định thời gian sôi), mỗi miếng nguyên liệu tính dẫn nhiệt từ ngoài vào trong theo hình dạng và kích thước, độ chín cảm quan tách khỏi an toàn thực phẩm (nhiệt độ lõi theo USDA FSIS), nguyên liệu lấy theo đơn vị thật (quả, con, củ, tép, g, ml).

## Hai chế độ nấu

- **Nấu theo công thức chuẩn**: chọn số người ăn; các bước mẫu tự nhân theo số người. Sửa lượng, lửa, số phút từng bước, hoặc bỏ chọn một bước để bỏ qua. Bấm "Mở các bước này trong Bếp tự do" để nấu tiếp bằng tay.
- **Bếp tự do**: không có bước gợi ý sẵn.
  - Lấy nguyên liệu ra thớt theo đơn vị dùng (trứng theo quả, gà theo con, tỏi theo tép...), chọn cỡ mỗi đơn vị trong khoảng thật, có độ tươi.
  - Sơ chế theo nhóm nấu: vo, ngâm, chặt, thái, xé (chỉ khi đã chín)... Ướp với gia vị tự chọn.
  - Bắc nồi, chảo, vỉ, xửng, thau. Luộc là nồi có nước, chiên là chảo có dầu, nướng là vỉ, hấp là xửng.
  - Chỉnh lửa, đậy nắp, đảo liên tục, lật mặt, đổ nước, nêm, cho vào, vớt ra, đổ sang nồi khác, đổ bỏ nước chần, trộn nhân. "Đun tới khi sôi" chạy đồng hồ cho tới khi nồi sôi.
  - Mỗi miếng hiện nhiệt độ lõi và đã đạt an toàn hay chưa. Thao tác trái trạng thái bị từ chối (bóc vỏ trứng sống, đánh tan trứng chín).
  - "Đun thêm N phút" chạy mọi nồi trên bếp cùng lúc.
  - "Nếm" cho biết vị nước trong nồi đang nhạt hay đậm so với món chuẩn.
  - Có hoàn tác. Tải hoặc nạp kịch bản đã làm dạng .json.
  - Dọn ra bát: chọn nền (múc từ nồi nào), thứ bày lên mặt bát, thứ rắc kèm, số bát (để trống thì tự tính theo bát chuẩn).

Kết quả gồm điểm, hạng và 4 mặt (Thành phần 30%, Vị 35%, Kết cấu và độ chín 25%, Hương 10%). Có bảng "Vì sao mất điểm" xếp từ điểm mất nhiều nhất, chi phí mỗi bát, giá thị trường, khách, lợi nhuận và bảng thử giá. Tải kết quả được dạng .xlsx. Lịch sử nấu thử lưu trong trình duyệt.

Cuối trang có **Bộ kiểm thử nấu lệch công thức**: chạy 127 kịch bản lệch của 34 món với file đang nạp để xem điểm thay đổi ra sao sau khi chỉnh tham số trong Excel.

## Dữ liệu

Trang đọc file Excel `data/cong-thuc-mac-dinh.xlsx`, hoặc file bạn chọn có cùng cấu trúc. Mô hình v7 dùng thêm các sheet:

- **Đơn vị và quy cách**: đơn vị mua, đơn vị dùng, khối lượng mỗi đơn vị, miếng lớn nhất, tỷ lệ ăn được, hình dạng, độ dày.
- **Nhóm nấu**: tính chất nhiệt (ρ, cp, k), nhiệt độ an toàn, mô hình chín, tiết vị, thấm, xém, thao tác sơ chế được phép (dòng 2 là khóa).
- **Cách sơ chế**: hình dạng và kích thước sau cắt, điều kiện trạng thái (sống, chín), hệ số thấm, thoát mùi.
- **Kịch bản chuẩn**: cách nấu mẫu của từng món. Bát chuẩn để so sánh được sinh ra từ kịch bản này.
- **Tham số mô phỏng**: hằng số vật lý và chấm điểm (cột Khóa do chương trình đọc).
- **Danh mục NL**: thêm cột Nhóm nấu.

## Chạy trên máy

Phải mở qua máy chủ web, không mở trực tiếp file `index.html`:

```
python -m http.server 8000
```

Sau đó mở http://localhost:8000. Trên WAMP: chép cả thư mục vào `www` rồi mở qua `http://localhost/<tên-thư-mục>/`.

## Đưa lên GitHub Pages

1. Tạo repository, đưa toàn bộ thư mục lên nhánh `main`, gồm cả file `.nojekyll`.
2. Vào Settings → Pages → Source = **Deploy from a branch** → `main` / `(root)`.
3. Mỗi lần cập nhật, đổi số `?v=` ở `index.html` để trình duyệt không dùng bản cũ.

Thư viện đọc Excel (SheetJS 0.18.5) nằm sẵn trong `vendor/`, không cần mạng ngoài, nên chạy được cả ở mạng nội bộ.

## Cấu trúc mã

| File | Vai trò |
|---|---|
| `sim.js` | Trình mô phỏng bếp: nồi (cân bằng năng lượng), nguyên liệu, các thao tác |
| `thermo.js` | Dẫn nhiệt trong miếng (sai phân ẩn, 12 lớp), động học hao nước, collagen, liều chín |
| `judge.js` | So bát với bát chuẩn, điểm 4 mặt, trần, chặn món, kinh doanh |
| `day.js` | Vòng một ngày: chợ, kho, tủ lạnh, nấu từ kho, khách, bán, tổng kết (không đụng DOM) |
| `dayui.js` | Giao diện Quán một ngày |
| `picker.js` | Bộ chọn nguyên liệu theo danh mục và nhóm con |
| `csdl/` | Sơ đồ cơ sở dữ liệu, schema.sql, seed.sql |
| `vendor/mermaid-11.4.1.min.js` | Vẽ sơ đồ (MIT), để sẵn cho mạng nội bộ |
| `parse.js` | Đọc các sheet dữ liệu món, nguyên liệu, tham số |
| `simcfg.js`, `cfgload.js` | Đọc các sheet v7 thành cấu hình mô phỏng |
| `cases.js` | Bộ kiểm thử nấu lệch |
| `app.js` | Giao diện |
