import type { Words } from "./en.js";

/** tafs cloud's words in Azerbaijani: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const az: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "Məlumatlarınız və süni intellekt",
  ai_consent_lines: ["tafs Coach və taf-larınız üçün Anthropic-in Claude AI-ından istifadə edir.", "Onu bizim üçün Anthropic və ya subprosessorlar səhifəmizdəki bulud provayderlərindən biri işlədir. O səhifə hansı olduğunu və harada olduğunu göstərir.", "Coach və taf-larınız AI agentləridir: yazdıqları AI tərəfindən yaradılır və səhv ola bilər. Taf-ın şirkətinizdən kənara göndərdiyi mesaj onun AI agenti tərəfindən yazıldığını bildirir.", "Ona nə göndərilir: Coach-a və taf-larınıza yazdıqlarınız, əlavə etdiyiniz fayllar, qoşulmuş tətbiqlərinizin təsdiq etdiyiniz oxumalar üçün Coach-a və işləyərkən taf-a qaytardıqları və Coach tətbiqdə sizə kömək edərkən ekranınızda olanlar, həmçinin taf və ya Coach-un sizin üçün açdığı veb-saytların mətni və şəkilləri.", "Heç vaxt nə göndərilmir: qoşulmuş tətbiqlərinizin və veb-saytların istifadə etdiyi parollar, kodlar və açarlar, veb-sayta daxil edilən kart nömrələri və təhlükəsizlik kodları və ya barmaq iziniz. Şəkildə bu sahələr örtülür, əks halda şəkil çəkilmir, ödəniş alınan səhifənin isə heç vaxt şəkli çəkilmir.", "Onu işlədən şirkət ondan cavab vermək üçün istifadə edir və 30 gün ərzində silir, istifadə qaydalarını pozduğu qeyd olunmadıqca və ya qanun saxlanmasını tələb etmədikcə.", "İcazə verməyincə heç nə göndərilmir. Hesabda geri götürə bilərsiniz."],
  ai_consent_lines_v4: ["tafs Coach və taf-larınız üçün Anthropic-in Claude AI-ından istifadə edir.", "Onu bizim üçün Anthropic və ya subprosessorlar səhifəmizdəki bulud provayderlərindən biri işlədir. O səhifə hansı olduğunu və harada olduğunu göstərir.", "Coach və taf-larınız AI agentləridir: yazdıqları AI tərəfindən yaradılır və səhv ola bilər. Taf-ın şirkətinizdən kənara göndərdiyi mesaj onun AI agenti tərəfindən yazıldığını bildirir.", "Ona nə göndərilir: Coach-a və taf-larınıza yazdıqlarınız, əlavə etdiyiniz fayllar, qoşulmuş tətbiqlərinizin taf-a işləyərkən qaytardıqları və Coach tətbiqdə sizə kömək edərkən ekranınızda olanlar, həmçinin taf və ya Coach-un sizin üçün açdığı veb-saytların mətni və şəkilləri.", "Heç vaxt nə göndərilmir: qoşulmuş tətbiqlərinizin və veb-saytların istifadə etdiyi parollar, kodlar və açarlar, veb-sayta daxil edilən kart nömrələri və təhlükəsizlik kodları və ya barmaq iziniz. Şəkildə bu sahələr örtülür, əks halda şəkil çəkilmir, ödəniş alınan səhifənin isə heç vaxt şəkli çəkilmir.", "Onu işlədən şirkət ondan cavab vermək üçün istifadə edir və 30 gün ərzində silir, istifadə qaydalarını pozduğu qeyd olunmadıqca və ya qanun saxlanmasını tələb etmədikcə.", "İcazə verməyincə heç nə göndərilmir. Hesabda geri götürə bilərsiniz."],
  ai_consent_lines_v3: ["tafs Coach və taf-larınız üçün Anthropic-in Claude AI-ından istifadə edir.", "Onu bizim üçün Anthropic və ya subprosessorlar səhifəmizdəki bulud provayderlərindən biri işlədir. O səhifə hansı olduğunu və harada olduğunu göstərir.", "Coach və taf-larınız AI agentləridir: yazdıqları AI tərəfindən yaradılır və səhv ola bilər. Taf-ın şirkətinizdən kənara göndərdiyi mesaj onun AI agenti tərəfindən yazıldığını bildirir.", "Ona nə göndərilir: Coach-a və taf-larınıza yazdıqlarınız, əlavə etdiyiniz fayllar, qoşulmuş tətbiqlərinizin taf-a işləyərkən qaytardıqları və Coach tətbiqdə sizə kömək edərkən ekranınızda olanlar, həmçinin taf və ya Coach-un sizin üçün açdığı veb-saytların şəkilləri.", "Heç vaxt nə göndərilmir: qoşulmuş tətbiqlərinizin və veb-saytların istifadə etdiyi parollar, kodlar və açarlar, veb-sayta daxil edilən kart nömrələri və təhlükəsizlik kodları və ya barmaq iziniz. Şəkildə bu sahələr örtülür, əks halda şəkil çəkilmir, ödəniş alınan səhifənin isə heç vaxt şəkli çəkilmir.", "Onu işlədən şirkət ondan cavab vermək üçün istifadə edir və 30 gün ərzində silir, istifadə qaydalarını pozduğu qeyd olunmadıqca və ya qanun saxlanmasını tələb etmədikcə.", "İcazə verməyincə heç nə göndərilmir. Hesabda geri götürə bilərsiniz."],
  // The lines a yes at version 2 agreed to, shown to whoever gave it until they answer version 3.
  ai_consent_lines_v2: ["tafs Coach və taf-larınız üçün Anthropic-in Claude AI-ından istifadə edir.","Onu bizim üçün Anthropic və ya subprosessorlar səhifəmizdəki bulud provayderlərindən biri işlədir. O səhifə hansı olduğunu və harada olduğunu göstərir.","Coach və taf-larınız AI agentləridir: yazdıqları AI tərəfindən yaradılır və səhv ola bilər. Taf-ın şirkətinizdən kənara göndərdiyi mesaj onun AI agenti tərəfindən yazıldığını bildirir.","Ona nə göndərilir: Coach-a və taf-larınıza yazdıqlarınız, əlavə etdiyiniz fayllar, qoşulmuş tətbiqlərinizin taf-a işləyərkən qaytardıqları və Coach tətbiqdə sizə kömək edərkən ekranınızda olanlar.","Heç vaxt nə göndərilmir: qoşulmuş tətbiqlərinizin istifadə etdiyi parollar və açarlar və ya barmaq iziniz.","Onu işlədən şirkət ondan cavab vermək üçün istifadə edir və 30 gün ərzində silir, istifadə qaydalarını pozduğu qeyd olunmadıqca və ya qanun saxlanmasını tələb etmədikcə.","İcazə verməyincə heç nə göndərilmir. Hesabda geri götürə bilərsiniz."],
  // Shown once to whoever gave a yes at version 2, with Allow and Not now: Not now keeps their yes at 2.
  ai_consent_whats_new: "Yeni: tafs süni intellektə veb-saytların şəkillərini göndərə bilər ki, səhifənin necə göründüyünü görsün. \"İndi yox\" seçsəniz, taf-larınız onlarsız işləməyə davam edir. Süni intellekt taf və ya Coach-un sizin üçün açdığı veb-saytların mətnini onsuz da oxuyur və göndərilənlər haqqında sətir indi bunu deyir.",
  ai_consent_whats_new_v3: "Daha aydın desək: süni intellekt taf və ya Coach-un sizin üçün açdığı veb-saytların şəkilləri ilə yanaşı mətnini də oxuyur. Əvvəlkindən artıq heç nə göndərilmir.",
  ai_consent_whats_new_v4: "Daha aydın desək: qoşulmuş tətbiqlərinizin təsdiq etdiyiniz oxumalar üçün Coach-a qaytardıqları da süni intellektə göndərilir. Coach tətbiqi yalnız siz oxumanı təsdiq etdikdə oxuyur.",
  ai_consent_now_anthropic: "Hazırda: birbaşa Anthropic, ABŞ-da və digər ölkələrdə.",
  ai_consent_now_bedrock: "Hazırda: Amazon Web Services, Aİ-də.",
  ai_consent_now_vertex: "Hazırda: Google Cloud, Aİ-də; sui-istifadə yoxlamaları üçün bunları Anthropic ilə paylaşa bilər.",
  ai_consent_now_foundry: "Hazırda: Microsoft Azure, Aİ-də; məlumatları Anthropic emal edir.",
  ai_consent_allow: "İcazə verin",
  ai_consent_not_now: "İndi yox",
  ai_consent_withdraw: "Geri götürün",
  ai_consent_given: "Süni intellekt istifadəsi: icazə verilib",
  approval_look_not_consented: "Bu bağlantı süni intellektə veb-saytların şəkillərini göndərəcək, hesabınız isə buna icazə verməyib. Hesab › Məlumatlarınız və süni intellekt bölməsində icazə verin, sonra yenidən təsdiqləyin.",
  ai_consent_needed: "Əvvəlcə süni intellektin istifadəsinə icazə verin: Coach və taf-larınızın cavab vermək üçün buna ehtiyacı var.",
  ai_consent_paused_no_one: "Fasilədədir: bu taf-ın işləmələri üçün hələ heç kim süni intellektin istifadəsinə icazə verməyib. taf-ları idarə edən kimsə Hesab bölməsində icazə verən kimi davam edəcək.",
  ai_consent_paused_not_given: "Fasilədədir: bu taf-ın işləmələri üçün süni intellektin istifadəsinə icazə geri götürülüb. Yenidən icazə veriləndə və ya taf-ları idarə edən kimsə onu öz üzərinə götürəndə davam edəcək.",
  ai_consent_paused_left: "Fasilədədir: işləmələrinin süni intellekt razılığından istifadə etdiyi şəxs artıq hesabda deyil. taf-ları idarə edən kimsə onu öz üzərinə götürəndə davam edəcək.",
  push_ask_body: "Kompüteriniz təsdiqinizi istəyir. Nə olduğunu görmək üçün tafs-ı açın.",
  // The card for a taf with no app (en.ts approval_no_app_text), as the apps' catalog says it (app/strings).
  approval_no_app_text: "Heç bir tətbiq qoşulmayıb və onun Card-ı yoxdur, ona görə də heç bir tətbiqdə hərəkət edə və pul köçürə bilməz. Qurmaq üçün təsdiqləyin.",
  refusal_making_paused: (time: string) => `Coach bu gün çox şey hazırladı, ona görə də yeni tafs hazırlamaq ${time} vaxtına qədər dayanır. İndiyədək hazırlanan hər şey saxlanılır.`,
  refusal_making_paused_running: (time: string) => `Coach başqa işlər bitənə qədər bu günün limitindədir. Bir neçə dəqiqədən sonra yenidən cəhd edin; hələ də dayanıbsa, ${time} vaxtında davam edəcək. İndiyədək hazırlanan hər şey saxlanılır.`,
  // The home screen (en.ts home_), as the apps' catalog words it (app/strings).
  home_finish_setup: "Qurulmanı bitirin",
  home_discard: "Ləğv edin",
  home_discard_title: "Bu qurulma ləğv edilsin?",
  home_discard_text: "Onun Card-ı geri götürülür və onu quran çat bitir. Heç nə işləmir.",
  home_discard_yes: "Ləğv edin",
  home_discard_no: "Saxlayın",
  home_setting_up_theirs: "Bunu başqası qurur. Yalnız o bitirə və ya ləğv edə bilər.",
  home_setting_up_managers: "Onu yalnız Card-larını idarə edə bilən biri ləğv edə bilər.",
  home_discard_text_kept: "Onun Card-ı geri götürülür. Heç nə işləmir.",
  home_needs_you_none: "Sizə heç nə lazım deyil.",
  home_needs_you: (n, form) => (form === "one" ? `${n} sizi gözləyir.` : `${n} sizi gözləyir.`),
  home_working: (n, form) => (form === "one" ? `${n} taf işləyir.` : `${n} taf işləyir.`),
  home_ready: (n, form) => (form === "one" ? `${n} taf hazırdır.` : `${n} taf hazırdır.`),
};
