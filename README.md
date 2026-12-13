# Bếp thử Quán Âm Dương v7.1

Trang web tĩnh có hai phần, chuyển bằng hai thẻ ngay dưới mục Nạp công thức:

- **Bếp thử**: nấu thử 34 món theo mô hình v7, xem độ ngon, số bát, chi phí, lợi nhuận.
- **Quán một ngày** (mới ở v7.1): chơi trọn vòng một ngày, nhiều ngày liền: đi chợ, cất kho và tủ lạnh, nấu, đi bán cho khách người và khách ma, tổng kết.

## Quán một ngày

1. **Đi chợ** (4-12 giờ): chọn giờ ra chợ. Giá mỗi nguyên liệu đổi theo ngày (rau dao động mạnh hơn thịt, gạo). Đi trễ hàng còn ít và kém tươi; từ 10 giờ hàng tươi bán xả rẻ hơn. Mua theo đơn vị bán thật (con, bó, kg lẻ 0,1, hộp, chai...). Ô "Lên danh sách theo món" tính lượng cần cho số mẻ chọn, trừ hàng đang có, và mua đủ bằng một nút.
2. **Cất đồ**: kho khô, ngăn mát, ngăn đông có sức chứa theo lít. Mỗi lô già đi theo hạn của nơi đang cất. Thịt, cá, trứng, đậu hũ để ngoài tủ quá 2 giờ (1 giờ khi trên 32 °C) phải bỏ (USDA). Rau lá cho vào ngăn đông bị giới hạn độ tươi. Có nút cất tự động.
3. **Nấu** (từ 13 giờ, 2 họng bếp): nấu nửa mẻ hoặc một mẻ chuẩn, lấy lô sắp hết hạn trước, độ tươi của lô vào thẳng mô phỏng bếp. Muốn nấu theo cách riêng: nấu ở Bếp thử rồi bấm "Đưa mẻ này vào quầy" (trừ nguyên liệu trong kho). Món thừa hôm trước hâm lại được (trừ điểm).
4. **Đi bán** (18-2 giờ): đặt giá từng mẻ. Khách người và khách ma tới theo giờ, mỗi khách có mức sẵn sàng trả riêng, chọn món theo độ hút khách và khẩu vị; một người dọn món nên đông quá khách bỏ về. Khách ma trả tiền âm.
5. **Tổng kết**: doanh thu, giá vốn, hao hụt, lợi nhuận, danh tiếng; chọn cất hay bỏ món thừa; sang ngày sau.

Tiến trình tự lưu trong trình duyệt. Có nút tải và nạp tiến trình dạng .json. Cùng "hạt giống" thì cùng giá chợ và cùng dòng khách, để so hai cách chơi.

Mọi tham số của phần này ở sheet **Tham số quán**; yêu cầu FR/BR ở sheet **Thiết kế quán một ngày**; kết quả 24 kiểm thử ở sheet **Kiểm thử quán một ngày**.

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
| `parse.js` | Đọc các sheet dữ liệu món, nguyên liệu, tham số |
| `simcfg.js`, `cfgload.js` | Đọc các sheet v7 thành cấu hình mô phỏng |
| `cases.js` | Bộ kiểm thử nấu lệch |
| `app.js` | Giao diện |
