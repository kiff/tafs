import type { Words } from "./en.js";

/** tafs cloud's words in Nepali: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const ne: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "तपाईंको डेटा र AI",
  ai_consent_lines: ["tafs ले Coach र तपाईंका taf का लागि Anthropic को Claude AI प्रयोग गर्छ।","Anthropic, वा हाम्रो सबप्रोसेसर पृष्ठमा भएका क्लाउड प्रदायकमध्ये एउटाले, हाम्रा लागि यसलाई चलाउँछ। त्यो पृष्ठले कुन र कहाँ भन्छ।","Coach र तपाईंका taf AI एजेन्ट हुन्: तिनले लेखेको कुरा AI ले बनाउँछ र गलत हुन सक्छ। कुनै taf ले तपाईंको कम्पनीबाहिर पठाउने सन्देशमा यो AI एजेन्टले लेखेको हो भनिएको हुन्छ।","यसलाई के पठाइन्छ: तपाईंले Coach र आफ्ना taf लाई लेख्नुभएको कुरा, तपाईंले संलग्न गर्नुभएका फाइल, taf काम गर्दा तपाईंका जोडिएका एपहरूले त्यसलाई फर्काउने कुरा, र Coach ले एपमा तपाईंलाई मद्दत गर्दा तपाईंको स्क्रिनमा भएको कुरा।","के कहिल्यै पठाइँदैन: तपाईंका जोडिएका एपहरूले प्रयोग गर्ने पासवर्ड र कुञ्जी, वा तपाईंको औँठाछाप।","यसलाई जुन कम्पनीले चलाए पनि, त्यसले जवाफ दिन पठाइएको कुरा प्रयोग गर्छ र 30 दिनभित्र मेटाउँछ। तर त्यस कम्पनीको प्रयोग नियम तोडेको भनी चिन्ह लगाइएमा, वा कानुनले राख्न मागेमा, त्यो मेटाइँदैन।","तपाईंले अनुमति नदिएसम्म केही पनि पठाइँदैन। तपाईं खातामा अनुमति फिर्ता लिन सक्नुहुन्छ।"],
  ai_consent_now_anthropic: "अहिले: Anthropic आफैँ, संयुक्त राज्य अमेरिका र अन्य देशहरूमा।",
  ai_consent_now_bedrock: "अहिले: Amazon Web Services, EU मा।",
  ai_consent_now_vertex: "अहिले: Google Cloud, EU मा, जसले दुरुपयोग जाँचका लागि यसलाई Anthropic सँग साझा गर्न सक्छ।",
  ai_consent_now_foundry: "अहिले: Microsoft Azure, EU मा, र Anthropic ले यसलाई प्रशोधन गर्छ।",
  ai_consent_allow: "अनुमति दिनुहोस्",
  ai_consent_not_now: "अहिले होइन",
  ai_consent_withdraw: "रद्द गर्नुहोस्",
  ai_consent_given: "AI प्रयोग: अनुमति दिइएको",
  ai_consent_needed: "पहिले AI प्रयोगलाई अनुमति दिनुहोस्: जवाफ दिन Coach र तपाईंका taf लाई यो चाहिन्छ।",
  ai_consent_paused_no_one: "पज गरिएको: यो taf का रनहरूका लागि अहिलेसम्म कसैले AI प्रयोगलाई अनुमति दिएको छैन। taf व्यवस्थापन गर्ने कसैले खातामा अनुमति दिनेबित्तिकै यो जारी रहन्छ।",
  ai_consent_paused_not_given: "पज गरिएको: यो taf का रनहरूका लागि AI प्रयोगको अनुमति फिर्ता लिइयो। फेरि अनुमति दिइनेबित्तिकै, वा taf व्यवस्थापन गर्ने कसैले यसको जिम्मा लिनेबित्तिकै यो जारी रहन्छ।",
  ai_consent_paused_left: "पज गरिएको: जसको AI सहमति यसका रनहरूले प्रयोग गर्थे, ती व्यक्ति अब खातामा छैनन्। taf व्यवस्थापन गर्ने कसैले यसको जिम्मा लिनेबित्तिकै यो जारी रहन्छ।",
};
