import type { Words } from "./en.js";

/** tafs cloud's words in Mongolian: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const mn: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. The seven lines are the Privacy page's, which quotes them "in these words" (kiff.dev's
  // /<lang>/privacy, "ai-in-tafs", its first bullet split at the sentence end): change one only with the other.
  ai_consent_title: "Таны өгөгдөл ба хиймэл оюун",
  ai_consent_lines: ["tafs нь Coach болон таны taf-уудад Anthropic-ийн Claude AI-г ашигладаг.","Үүнийг бидний өмнөөс Anthropic эсвэл манай туслан боловсруулагчдын хуудсанд байгаа үүлэн үйлчилгээ үзүүлэгчдийн аль нэг нь ажиллуулдаг. Аль нь, хаана болохыг тэр хуудас хэлдэг.","Coach болон таны taf-ууд бол AI агентууд: тэдний бичсэнийг AI үүсгэдэг бөгөөд алдаатай байж болно. Taf таны компаниас гадуур илгээсэн мессеж AI агент бичсэн гэдгийг хэлнэ.","Түүнд юу илгээгддэг: та Coach болон taf-уудадаа бичсэн зүйл, хавсаргасан файлууд, таны холбосон аппууд taf-д ажиллаж байх үед буцаасан зүйл, мөн Coach танд аппад тусалж байх үед таны дэлгэц дээр байгаа зүйл.","Юу хэзээ ч илгээгддэггүй: таны холбосон аппуудын ашигладаг нууц үг, түлхүүр, мөн таны хурууны хээ.","Үүнийг ажиллуулж буй компани хариулахад ашиглаж, 30 хоногийн дотор устгадаг; хэрэв тэр компанийн ашиглалтын дүрмийг зөрчсөн гэж тэмдэглэгдсэн эсвэл хууль хадгалахыг шаардсан бол хамаарахгүй.","Та зөвшөөрөх хүртэл юу ч илгээгддэггүй. Та Бүртгэл хэсэгт татгалзаж болно."],
  ai_consent_now_anthropic: "Одоогоор: Anthropic өөрөө, АНУ болон бусад улсад.",
  ai_consent_now_bedrock: "Одоогоор: Amazon Web Services, ЕХ-нд.",
  ai_consent_now_vertex: "Одоогоор: Google Cloud, ЕХ-нд; урвуулан ашиглалтыг шалгахын тулд Anthropic-тай хуваалцаж болно.",
  ai_consent_now_foundry: "Одоогоор: Microsoft Azure, ЕХ-нд; өгөгдлийг Anthropic боловсруулдаг.",
  ai_consent_allow: "Зөвшөөрөх",
  ai_consent_not_now: "Одоо биш",
  ai_consent_withdraw: "Хүчингүй болгох",
  ai_consent_given: "Хиймэл оюун ашиглах: зөвшөөрсөн",
  ai_consent_needed: "Эхлээд хиймэл оюун ашиглахыг зөвшөөрнө үү: Coach болон таны taf-уудад хариулахад хэрэгтэй.",
  ai_consent_paused_no_one: "Түр зогссон: энэ taf-ын ажиллагаанд хиймэл оюун ашиглахыг одоогоор хэн ч зөвшөөрөөгүй. taf удирддаг хэн нэгэн Бүртгэл хэсэгт зөвшөөрмөгц үргэлжилнэ.",
  ai_consent_paused_not_given: "Түр зогссон: энэ taf-ын ажиллагаанд хиймэл оюун ашиглах зөвшөөрлийг цуцалсан. Дахин зөвшөөрөх эсвэл taf удирддаг хэн нэгэн хариуцаж авмагц үргэлжилнэ.",
  ai_consent_paused_left: "Түр зогссон: ажиллагаандаа хиймэл оюуны зөвшөөрлийг нь ашиглаж байсан хүн бүртгэлд байхгүй болсон. taf удирддаг хэн нэгэн хариуцаж авмагц үргэлжилнэ.",
};
