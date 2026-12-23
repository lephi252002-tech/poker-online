# Poker Night — Texas Hold'em Online (6-Max)

Game Poker Texas Hold'em nhiều người chơi qua mạng, giao diện responsive ưu tiên iPhone. Dùng chip ảo, không có nạp/rút tiền.

## Chạy thử trên máy tính

1. Cài Node.js 18 trở lên.
2. Giải nén thư mục.
3. Mở Terminal tại thư mục dự án và chạy:

   ```bash
   npm install
   npm start
   ```

4. Mở `http://localhost:3000`.
5. Để chơi cùng nhau, tất cả người chơi cần truy cập cùng một địa chỉ máy chủ và nhập cùng mã bàn (ví dụ `HANOI6`).

## Đưa lên Internet để chơi trên iPhone

Triển khai thư mục này lên một dịch vụ hosting Node.js có hỗ trợ WebSocket (ví dụ Render, Railway hoặc VPS). Đặt lệnh build là `npm install`, lệnh chạy là `npm start`. Sau khi deploy, mở URL HTTPS trên iPhone và chia sẻ URL + mã bàn cho bạn bè.

## Luật và giới hạn hiện tại

- Texas Hold'em, tối đa 6 ghế, 2 lá riêng và 5 lá chung.
- Blind 10/20, stack ban đầu 1.000 chip.
- Fold, check, call, raise, all-in; xếp hạng bài 5 lá tốt nhất từ 7 lá.
- Có chia pot phụ theo mức đóng góp khi showdown.
- Người chơi được xem bài riêng; bài đối thủ chỉ lật ở showdown.
- Máy chủ là nguồn trạng thái chính; chip chỉ là chip ảo.

## Lưu ý trước khi phát hành rộng

Đây là bản MVP để thử nghiệm. Nên bổ sung kiểm thử luật cược (đặc biệt raise/all-in và side pot), giới hạn tần suất sự kiện, xác thực tài khoản, lưu trữ bền vững, reconnect/resume, timeout tự động, giám sát và kiểm thử tải trước khi mở công khai. Hiện tại trạng thái bàn lưu trong RAM nên sẽ mất khi máy chủ khởi động lại. Không dùng cho cá cược tiền thật.
