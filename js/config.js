// 기록을 보낼 주소: 인터넷에 올린 페이지(https)는 구글 시트, 이 PC의 serve.py(http)로 연 페이지는 serve.py가 받는다.
const SHEET = "https://script.google.com/macros/s/AKfycbwCTO8_-BSkvkHNaxASLaYZHZITZrIVcXzZSG5Gx0AB3OMTbdK4-g7ab5-5SSM7kczW/exec";
export const LOG_URL = location.protocol === "https:" ? SHEET : "log";
