import type { Words } from "./en.js";

/** tafs cloud's words in Lao: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const lo: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "ຂໍ້ມູນຂອງທ່ານ ແລະ AI",
  ai_consent_lines: ["tafs ໃຊ້ Claude AI ຂອງ Anthropic ສຳລັບ Coach ແລະ taf ຂອງທ່ານ.", "Anthropic ຫຼື ຜູ້ໃຫ້ບໍລິການຄລາວໃດໜຶ່ງໃນໜ້າຜູ້ປະມວນຜົນຍ່ອຍຂອງພວກເຮົາ ດຳເນີນງານມັນໃຫ້ພວກເຮົາ. ໜ້ານັ້ນບອກວ່າແມ່ນໃຜ ແລະ ຢູ່ໃສ.", "Coach ແລະ taf ຂອງທ່ານເປັນຕົວແທນ AI: ສິ່ງທີ່ພວກມັນຂຽນຖືກສ້າງໂດຍ AI ແລະ ອາດຜິດພາດ. ຂໍ້ຄວາມທີ່ taf ສົ່ງນອກບໍລິສັດຂອງທ່ານບອກວ່າຕົວແທນ AI ເປັນຜູ້ຂຽນ.", "ສິ່ງທີ່ສົ່ງໄປຫາມັນ: ສິ່ງທີ່ທ່ານຂຽນຫາ Coach ແລະ taf ຂອງທ່ານ, ໄຟລ໌ທີ່ທ່ານແນບ, ສິ່ງທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານສົ່ງຄືນໃຫ້ taf ໃນຂະນະທີ່ມັນເຮັດວຽກ, ແລະ ສິ່ງທີ່ຢູ່ໃນໜ້າຈໍຂອງທ່ານໃນຂະນະທີ່ Coach ຊ່ວຍທ່ານໃນແອັບ, ແລະ ຮູບພາບຂອງເວັບໄຊທີ່ taf ຫຼື Coach ເປີດໃຫ້ທ່ານ.", "ສິ່ງທີ່ບໍ່ເຄີຍສົ່ງ: ລະຫັດຜ່ານ, ລະຫັດ ແລະ ກຸນແຈທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານ ແລະ ເວັບໄຊໃຊ້, ເລກບັດ ແລະ ລະຫັດຄວາມປອດໄພ, ຫຼື ລາຍນິ້ວມືຂອງທ່ານ. ໃນຮູບພາບ ຊ່ອງເຫຼົ່ານັ້ນຖືກປິດໄວ້, ບໍ່ດັ່ງນັ້ນຈະບໍ່ຖ່າຍ, ແລະ ໜ້າທີ່ຮັບການຊຳລະເງິນບໍ່ເຄີຍຖືກຖ່າຍ.", "ບໍລິສັດທີ່ດຳເນີນງານມັນ ໃຊ້ມັນເພື່ອຕອບ ແລະ ລຶບພາຍໃນ 30 ມື້, ເວັ້ນເສຍແຕ່ຖືກໝາຍວ່າລະເມີດກົດການນຳໃຊ້ຂອງບໍລິສັດນັ້ນ ຫຼື ກົດໝາຍກຳນົດໃຫ້ເກັບໄວ້.", "ບໍ່ມີຫຍັງຖືກສົ່ງຈົນກວ່າທ່ານຈະອະນຸຍາດ. ທ່ານຖອນໄດ້ໃນບັນຊີ."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs ໃຊ້ Claude AI ຂອງ Anthropic ສຳລັບ Coach ແລະ taf ຂອງທ່ານ.","Anthropic ຫຼື ຜູ້ໃຫ້ບໍລິການຄລາວໃດໜຶ່ງໃນໜ້າຜູ້ປະມວນຜົນຍ່ອຍຂອງພວກເຮົາ ດຳເນີນງານມັນໃຫ້ພວກເຮົາ. ໜ້ານັ້ນບອກວ່າແມ່ນໃຜ ແລະ ຢູ່ໃສ.","Coach ແລະ taf ຂອງທ່ານເປັນຕົວແທນ AI: ສິ່ງທີ່ພວກມັນຂຽນຖືກສ້າງໂດຍ AI ແລະ ອາດຜິດພາດ. ຂໍ້ຄວາມທີ່ taf ສົ່ງນອກບໍລິສັດຂອງທ່ານບອກວ່າຕົວແທນ AI ເປັນຜູ້ຂຽນ.","ສິ່ງທີ່ສົ່ງໄປຫາມັນ: ສິ່ງທີ່ທ່ານຂຽນຫາ Coach ແລະ taf ຂອງທ່ານ, ໄຟລ໌ທີ່ທ່ານແນບ, ສິ່ງທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານສົ່ງຄືນໃຫ້ taf ໃນຂະນະທີ່ມັນເຮັດວຽກ, ແລະ ສິ່ງທີ່ຢູ່ໃນໜ້າຈໍຂອງທ່ານໃນຂະນະທີ່ Coach ຊ່ວຍທ່ານໃນແອັບ.","ສິ່ງທີ່ບໍ່ເຄີຍສົ່ງ: ລະຫັດຜ່ານ ແລະ ກຸນແຈທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານໃຊ້, ຫຼື ລາຍນິ້ວມືຂອງທ່ານ.","ບໍລິສັດທີ່ດຳເນີນງານມັນ ໃຊ້ມັນເພື່ອຕອບ ແລະ ລຶບພາຍໃນ 30 ມື້, ເວັ້ນເສຍແຕ່ຖືກໝາຍວ່າລະເມີດກົດການນຳໃຊ້ຂອງບໍລິສັດນັ້ນ ຫຼື ກົດໝາຍກຳນົດໃຫ້ເກັບໄວ້.","ບໍ່ມີຫຍັງຖືກສົ່ງຈົນກວ່າທ່ານຈະອະນຸຍາດ. ທ່ານຖອນໄດ້ໃນບັນຊີ."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "ໃໝ່: tafs ສົ່ງຮູບພາບເວັບໄຊໃຫ້ AI ໄດ້ ເພື່ອໃຫ້ມັນເຫັນໜ້າເວັບຄືກັບທ່ານ. ຖ້າທ່ານເລືອກ ບໍ່ແມ່ນຕອນນີ້, taf ຂອງທ່ານຈະເຮັດວຽກຕໍ່ໄປໂດຍບໍ່ມີຮູບ.",
  ai_consent_now_anthropic: "ຕອນນີ້: Anthropic ເອງ, ໃນສະຫະລັດ ແລະ ປະເທດອື່ນໆ.",
  ai_consent_now_bedrock: "ຕອນນີ້: Amazon Web Services, ໃນ EU.",
  ai_consent_now_vertex: "ຕອນນີ້: Google Cloud, ໃນ EU, ເຊິ່ງອາດແບ່ງປັນມັນກັບ Anthropic ເພື່ອກວດສອບການລ່ວງລະເມີດ.",
  ai_consent_now_foundry: "ຕອນນີ້: Microsoft Azure, ໃນ EU, ໂດຍມີ Anthropic ເປັນຜູ້ປະມວນຜົນ.",
  ai_consent_allow: "ອະນຸຍາດ",
  ai_consent_not_now: "ບໍ່ແມ່ນຕອນນີ້",
  ai_consent_withdraw: "ຖອນ",
  ai_consent_given: "ການໃຊ້ AI: ອະນຸຍາດແລ້ວ",
  ai_consent_needed: "ກະລຸນາອະນຸຍາດການໃຊ້ AI ກ່ອນ: Coach ແລະ taf ຂອງທ່ານຕ້ອງການມັນເພື່ອຕອບ.",
  ai_consent_paused_no_one: "ຢຸດຊົ່ວຄາວແລ້ວ: ຍັງບໍ່ມີໃຜອະນຸຍາດການໃຊ້ AI ສຳລັບການແລ່ນຂອງ taf ນີ້ເທື່ອ. ມັນຈະສືບຕໍ່ ເມື່ອຜູ້ທີ່ຈັດການ taf ອະນຸຍາດໃນ ບັນຊີ.",
  ai_consent_paused_not_given: "ຢຸດຊົ່ວຄາວແລ້ວ: ການອະນຸຍາດໃຫ້ໃຊ້ AI ສຳລັບການແລ່ນຂອງ taf ນີ້ຖືກຖອນແລ້ວ. ມັນຈະສືບຕໍ່ ເມື່ອໄດ້ຮັບອະນຸຍາດອີກຄັ້ງ ຫຼື ຜູ້ທີ່ຈັດການ taf ຮັບຜິດຊອບມັນ.",
  ai_consent_paused_left: "ຢຸດຊົ່ວຄາວແລ້ວ: ຄົນທີ່ການແລ່ນຂອງມັນໃຊ້ຄວາມຍິນຍອມ AI ຂອງເຂົາ ບໍ່ຢູ່ໃນບັນຊີແລ້ວ. ມັນຈະສືບຕໍ່ ເມື່ອຜູ້ທີ່ຈັດການ taf ຮັບຜິດຊອບມັນ.",
};
