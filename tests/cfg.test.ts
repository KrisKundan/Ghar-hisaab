import { parseFirebaseConfig } from "../src/lib/firebase";
const pasted = `// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyD-example123",
  authDomain: "ghar-hisab-1234.firebaseapp.com",
  projectId: "ghar-hisab-1234",
  storageBucket: "ghar-hisab-1234.firebasestorage.app",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};`;
const a = parseFirebaseConfig(pasted);
const b = parseFirebaseConfig('{"apiKey":"k","authDomain":"a.firebaseapp.com","projectId":"p","appId":"x"}');
const c = parseFirebaseConfig("garbage");
console.log(a?.projectId === "ghar-hisab-1234" && a.appId === "1:1234567890:web:abcdef123456" && b?.projectId === "p" && c === null ? "config parser OK" : "config parser FAILED", a);
