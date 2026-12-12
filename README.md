# Bếp thử Quán Âm Dương v6

Trang web tĩnh để nấu thử 14 món của game theo mô hình v6 (mô phỏng bếp theo trạng thái) và xem độ ngon, số bát, chi phí, lợi nhuận.

## Hai chế độ nấu

- **Nấu theo công thức chuẩn**: chọn số người ăn; các bước mẫu tự nhân theo số người. Sửa lượng, lửa, số phút từng bước, hoặc bỏ chọn một bước để bỏ qua. Bấm "Mở các bước này trong Bếp tự do" để nấu tiếp bằng tay.
- **Bếp tự do**: không có bước gợi ý sẵn.
  - Lấy nguyên liệu ra thớt (có độ tươi).
  - Sơ chế theo nhóm nấu: vo, ngâm, chặt, thái, xé (chỉ khi đã chín)... Ướp với gia vị tự chọn.
  - Bắc nồi, chảo, vỉ, xửng, thau. Luộc là nồi có nước, chiên là chảo có dầu, nướng là vỉ, hấp là xửng.
  - Chỉnh lửa, đậy nắp, đổ nước, nêm, cho vào, vớt ra, đổ bỏ nước chần.
  - "Đun thêm N phút" chạy mọi nồi trên bếp cùng lúc.
  - "Nếm" cho biết vị nước trong nồi đang nhạt hay đậm so với món chuẩn.
  - Có hoàn tác. Tải hoặc nạp kịch bản đã làm dạng .json.
  - Dọn ra bát: chọn nền (múc từ nồi nào), thứ bày lên mặt bát, thứ rắc kèm, số bát (để trống thì tự tính theo bát chuẩn).

Kết quả gồm điểm, hạng và 4 mặt (Thành phần 30%, Vị 35%, Kết cấu và độ chín 25%, Hương 10%). Có bảng "Vì sao mất điểm" xếp từ điểm mất nhiều nhất, chi phí mỗi bát, giá thị trường, khách, lợi nhuận và bảng thử giá. Tải kết quả được dạng .xlsx. Lịch sử nấu thử lưu trong trình duyệt.

Cuối trang có **Bộ kiểm thử nấu lệch công thức**: chạy 81 kịch bản lệch với file đang nạp để xem điểm thay đổi ra sao sau khi chỉnh tham số trong Excel.

## Dữ liệu

Trang đọc file Excel `data/cong-thuc-mac-dinh.xlsx`, hoặc file bạn chọn có cùng cấu trúc. Mô hình v6 dùng thêm các sheet:

- **Nhóm nấu**: cách từng loại nguyên liệu chín, tiết vị, thấm, xém, mức chịu quá chín, thao tác sơ chế được phép.
- **Cách sơ chế**: hệ số thời gian chín, thấm, thoát mùi của từng cách cắt.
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
| `sim.js` | Trình mô phỏng bếp: trạng thái nguyên liệu, nồi, các thao tác, vật lý theo từng phút |
| `judge.js` | So bát với bát chuẩn, điểm 4 mặt, trần, chặn món, kinh doanh |
| `parse.js` | Đọc các sheet dữ liệu món, nguyên liệu, tham số |
| `simcfg.js`, `cfgload.js` | Đọc các sheet v6 thành cấu hình mô phỏng |
| `cases.js` | Bộ kiểm thử nấu lệch |
| `app.js` | Giao diện |
