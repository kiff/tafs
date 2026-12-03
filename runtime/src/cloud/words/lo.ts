import type { Words } from "./en.js";

/** tafs cloud's words in Lao: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const lo: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "ຂໍ້ມູນຂອງທ່ານ ແລະ AI",
  ai_consent_lines: ["tafs ໃຊ້ Claude AI ຂອງ Anthropic ສຳລັບ Coach ແລະ taf ຂອງທ່ານ.","Anthropic ຫຼື ໜຶ່ງໃນຜູ້ໃຫ້ບໍລິການຄລາວໃນໜ້າຜູ້ປະມວນຜົນຍ່ອຍຂອງພວກເຮົາ ເປັນຜູ້ດຳເນີນການມັນໃຫ້ພວກເຮົາ. ໜ້ານັ້ນບອກວ່າແມ່ນໃຜ ແລະ ຢູ່ໃສ.","Coach ແລະ taf ຂອງທ່ານແມ່ນຕົວແທນ AI: ສິ່ງທີ່ພວກມັນຂຽນແມ່ນສ້າງໂດຍ AI ແລະ ອາດຈະຜິດ. ຂໍ້ຄວາມທີ່ taf ສົ່ງອອກນອກບໍລິສັດຂອງທ່ານ ບອກວ່າມັນຖືກຂຽນໂດຍຕົວແທນ AI.","ສິ່ງທີ່ຖືກສົ່ງໄປຫາມັນ: ສິ່ງທີ່ທ່ານຂຽນຫາ Coach ແລະ taf ຂອງທ່ານ, ໄຟລ໌ທີ່ທ່ານແນບ, ສິ່ງທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານສົ່ງກັບຄືນໃຫ້ taf ໃນຂະນະທີ່ມັນເຮັດວຽກ, ແລະ ສິ່ງທີ່ຢູ່ໃນໜ້າຈໍຂອງທ່ານ ໃນຂະນະທີ່ Coach ຊ່ວຍທ່ານໃນແອັບ.","ສິ່ງທີ່ບໍ່ເຄີຍຖືກສົ່ງ: ລະຫັດຜ່ານ ແລະ ກະແຈທີ່ແອັບທີ່ເຊື່ອມຕໍ່ຂອງທ່ານໃຊ້, ຫຼື ລາຍນິ້ວມືຂອງທ່ານ.","ບໍລິສັດໃດກໍຕາມທີ່ດຳເນີນການມັນ ໃຊ້ສິ່ງທີ່ຖືກສົ່ງເພື່ອຕອບ ແລະ ລຶບມັນພາຍໃນ 30 ມື້, ເວັ້ນເສຍແຕ່ມັນຖືກໝາຍວ່າລະເມີດກົດການນຳໃຊ້ຂອງບໍລິສັດນັ້ນ ຫຼື ກົດໝາຍກຳນົດໃຫ້ເກັບຮັກສາໄວ້.","ບໍ່ມີຫຍັງຖືກສົ່ງ ຈົນກວ່າທ່ານຈະອະນຸຍາດ. ທ່ານສາມາດຖອນການອະນຸຍາດໄດ້ໃນ ບັນຊີ."],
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
