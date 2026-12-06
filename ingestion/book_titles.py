"""Authoritative English and Arabic titles for all 124 OpenITI 0728IbnTaymiyya works."""

from typing import Dict, Tuple

# Maps book_id -> (title_en, fallback_title_ar)
BOOK_TITLES: Dict[str, Tuple[str, str]] = {
    "0728IbnTaymiyya.AhadithCawaliMinIbnCarafa": (
        "al-Ahadith al-'Awali min Juz' Ibn 'Arafah",
        "الأحاديث العوالي من جزء ابن عرفة العبدي",
    ),
    "0728IbnTaymiyya.AhadithQussas": (
        "Ahadith al-Qussas",
        "أحاديث القصاص",
    ),
    "0728IbnTaymiyya.AmrBiMacruf": (
        "al-Amr bi-l-Ma'ruf wa-l-Nahy 'an al-Munkar",
        "الأمر بالمعروف والنهي عن المنكر",
    ),
    "0728IbnTaymiyya.AmradQulub": (
        "Amrad al-Qulub wa-Shifa'uha",
        "أمراض القلوب",
    ),
    "0728IbnTaymiyya.ArbacunaTaymiyya": (
        "al-Arba'una al-Taymiyyah",
        "الأربعون التيمية",
    ),
    "0728IbnTaymiyya.BayanTalbisJahmiyya": (
        "Bayan Talbis al-Jahmiyyah",
        "بيان تلبيس الجهمية",
    ),
    "0728IbnTaymiyya.BughyatMurtad": (
        "Bughyat al-Murtad (al-Sab'iniyyah)",
        "بغية المرتاد",
    ),
    "0728IbnTaymiyya.CaqidaWasitiyya": (
        "al-'Aqidah al-Wasitiyyah",
        "العقيدة الواسطية",
    ),
    "0728IbnTaymiyya.Cubudiyya": (
        "al-'Ubudiyyah",
        "العبودية",
    ),
    "0728IbnTaymiyya.DaqaiqTafsir": (
        "Daqa'iq al-Tafsir",
        "دقائق التفسير",
    ),
    "0728IbnTaymiyya.DarTacarud": (
        "Dar' Ta'arud al-'Aql wa-l-Naql",
        "درء التعارض",
    ),
    "0728IbnTaymiyya.FadlAbiBakr": (
        "Fadl Abi Bakr al-Siddiq",
        "فضل أبي بكر الصديق رضي الله عنه",
    ),
    "0728IbnTaymiyya.FaslFiAnnaDinAnbiyaWahid": (
        "Fasl fi Anna Din al-Anbiya' Wahid",
        "فصل في أن دين الأنبياء واحد",
    ),
    "0728IbnTaymiyya.FaslFiDalilCalaFadlArab": (
        "Fasl fi al-Dalil 'ala Fadl al-'Arab",
        "فصل في الدليل على فضل العرب",
    ),
    "0728IbnTaymiyya.FaslFiFadailAimmaArbaca": (
        "Fasl fi Fada'il al-A'immah al-Arba'ah",
        "فضائل الأئمة الأربعة",
    ),
    "0728IbnTaymiyya.FaslFiIshtiratHafzQuran": (
        "Fasl fi Ishtirat Hifz al-Qur'an",
        "فصل في اشتراط حفظ القرآن",
    ),
    "0728IbnTaymiyya.FaslFiMadarikKaraha": (
        "Fasl fi Madarik al-Karahah",
        "فصل في مدارك الكراهة",
    ),
    "0728IbnTaymiyya.FaslFiTazkiyyatNafs": (
        "Fasl fi Tazkiyyat al-Nafs",
        "فصل في تزكية النفس",
    ),
    "0728IbnTaymiyya.FatawaKubra": (
        "al-Fatawa al-Kubra",
        "الفتاوى الكبرى",
    ),
    "0728IbnTaymiyya.FiCabdMahabba": (
        "Mas'alah fi Mahabbat al-'Abd li-l-Khayr",
        "مسألة فيما إذا كان في العبد محبة لما هو خير وحق ومحمود في نفسه",
    ),
    "0728IbnTaymiyya.FurqanBaynaAwliya": (
        "al-Furqan bayna Awliya' al-Rahman wa-Awliya' al-Shaytan",
        "الفرقان بين أولياء الرحمن وأولياء الشيطان",
    ),
    "0728IbnTaymiyya.FutyaFiHukmQiyam": (
        "Futya fi Hukm al-Qiyam",
        "فتيا في حكم القيام",
    ),
    "0728IbnTaymiyya.HamawiyyaKubra": (
        "al-Fatwa al-Hamawiyyah al-Kubra",
        "الفتوى الحموية الكبرى",
    ),
    "0728IbnTaymiyya.HasanaWaSayyia": (
        "al-Hasanah wa-l-Sayyi'ah",
        "الحسنة والسيئة",
    ),
    "0728IbnTaymiyya.HijabMara": (
        "Hijab al-Mar'ah wa-Libasuha fi al-Salah",
        "حجاب المرأة ولباسها في الصلاة",
    ),
    "0728IbnTaymiyya.Hisba": (
        "al-Hisbah fi al-Islam",
        "الحسبة في الإسلام",
    ),
    "0728IbnTaymiyya.HuquqAlBayt": (
        "Huquq Al al-Bayt",
        "حقوق آل البيت",
    ),
    "0728IbnTaymiyya.IhtijajBiQadar": (
        "al-Ihtijaj bi-l-Qadar",
        "الاحتجاج بالقدر",
    ),
    "0728IbnTaymiyya.IkhtiyaratFiqhiyya": (
        "al-Ikhtiyarat al-Fiqhiyyah",
        "الاختيارات الفقهية",
    ),
    "0728IbnTaymiyya.Iklil": (
        "al-Iklil fi al-Mutashabih wa-l-Ta'wil",
        "الإكليل في المتشابه والتأويل",
    ),
    "0728IbnTaymiyya.Imama": (
        "al-Imamah fi Daw' al-Kitab wa-l-Sunnah",
        "الإمامة في ضوء الكتاب والسنة",
    ),
    "0728IbnTaymiyya.Iman": (
        "Kitab al-Iman",
        "كتاب الإيمان",
    ),
    "0728IbnTaymiyya.Intisar": (
        "al-Intisar li-Ahl al-Athar",
        "الانتصار لأهل الأثر",
    ),
    "0728IbnTaymiyya.IqtidaSirat": (
        "Iqtida' al-Sirat al-Mustaqim",
        "اقتضاء الصراط المستقيم",
    ),
    "0728IbnTaymiyya.Istighatha": (
        "al-Istighathah fi al-Radd 'ala al-Bakri",
        "الاستغاثة في الرد على البكري",
    ),
    "0728IbnTaymiyya.Istiqama": (
        "al-Istiqamah",
        "الاستقامة",
    ),
    "0728IbnTaymiyya.JamicMasail": (
        "Jami' al-Masa'il",
        "جامع المسائل",
    ),
    "0728IbnTaymiyya.JamicRasail": (
        "Jami' al-Rasa'il",
        "جامع الرسائل",
    ),
    "0728IbnTaymiyya.JawabFiHilf": (
        "Jawab fi al-Half",
        "جواب في الحلف",
    ),
    "0728IbnTaymiyya.JawabSahih": (
        "al-Jawab al-Sahih li-man Baddala Din al-Masih",
        "الجواب الصحيح لمن بدل دين المسيح",
    ),
    "0728IbnTaymiyya.KalimTayyib": (
        "al-Kalim al-Tayyib",
        "الكلم الطيب",
    ),
    "0728IbnTaymiyya.KhilafaWaMulk": (
        "al-Khilafah wa-l-Mulk",
        "الخلافة والملك",
    ),
    "0728IbnTaymiyya.LaaliNayyirat": (
        "al-La'ali al-Nayyirat",
        "اللآلئ النيرات",
    ),
    "0728IbnTaymiyya.MajmucFatawa": (
        "Majmu' al-Fatawa",
        "مجموع الفتاوى",
    ),
    "0728IbnTaymiyya.MajmucatRasailWaMasail": (
        "Majmu'at al-Rasa'il wa-l-Masa'il",
        "مجموعة الرسائل والمسائل",
    ),
    "0728IbnTaymiyya.ManasikHajj": (
        "Manasik al-Hajj",
        "مناسك الحج",
    ),
    "0728IbnTaymiyya.MasalaFiJamacatNisa": (
        "Mas'alah fi Jama'at al-Nisa'",
        "مسألة في جماعة من النساء",
    ),
    "0728IbnTaymiyya.MasalaFiKanais": (
        "Mas'alah fi al-Kana'is",
        "مسألة في الكنائس",
    ),
    "0728IbnTaymiyya.MasalaFiMurabata": (
        "Mas'alah fi al-Murabatah bi-l-Thughur",
        "مسألة في المرابطة بالثغور",
    ),
    "0728IbnTaymiyya.MasalaFiTawhidFalasifa": (
        "Mas'alah fi Tawhid al-Falasifah",
        "مسألة في توحيد الفلاسفة",
    ),
    "0728IbnTaymiyya.MasalaMardiniyya": (
        "al-Masa'il al-Mardiniyyah",
        "المسائل الماردينية",
    ),
    "0728IbnTaymiyya.MasalatHuduthCalam": (
        "Mas'alat Huduth al-'Alam",
        "مسألة حدوث العالم",
    ),
    "0728IbnTaymiyya.MazalimMushtaraka": (
        "al-Mazalim al-Mushtarakah",
        "المظالم المشتركة",
    ),
    "0728IbnTaymiyya.MinFatawaIbnTaymiyya": (
        "Min Fatawa Ibn Taymiyyah",
        "من فتاوى شيخ الإسلام ابن تيمية",
    ),
    "0728IbnTaymiyya.MinTurathShaykh": (
        "Min Turath Shaykh al-Islam",
        "من تراث شيخ الإسلام ابن تيمية",
    ),
    "0728IbnTaymiyya.MinhajSunna": (
        "Minhaj al-Sunnah al-Nabawiyyah",
        "منهاج السنة النبوية",
    ),
    "0728IbnTaymiyya.MunazaraMacaRifaciyya": (
        "Munazarah ma'a al-Rifa'iyyah",
        "مناظرة مع طائفة الرفاعية",
    ),
    "0728IbnTaymiyya.MuqaddimaFiUsulTafsir": (
        "Muqaddimah fi Usul al-Tafsir",
        "مقدمة في أصول التفسير",
    ),
    "0728IbnTaymiyya.MusawwadaFiUsulFiqh": (
        "al-Musawwadah fi Usul al-Fiqh",
        "المسودة في أصول الفقه",
    ),
    "0728IbnTaymiyya.MustadrakCalaMajmucFatawa": (
        "al-Mustadrak 'ala Majmu' al-Fatawa",
        "المستدرك على مجموع فتاوى شيخ الإسلام",
    ),
    "0728IbnTaymiyya.NaqdMaratibIjmac": (
        "Naqd Maratib al-Ijma'",
        "نقد مراتب الإجماع",
    ),
    "0728IbnTaymiyya.NazariyyatCaqd": (
        "Nazariyyat al-'Aqd",
        "نظرية العقد",
    ),
    "0728IbnTaymiyya.Nubuwwat": (
        "Kitab al-Nubuwwat",
        "النبوات",
    ),
    "0728IbnTaymiyya.Nusayriyya": (
        "al-Fatwa fi al-Nusayriyyah",
        "النصيرية",
    ),
    "0728IbnTaymiyya.QacidaCazimaFiFarq": (
        "Qa'idah 'Azimah fi al-Farq bayna 'Ibadat Ahl al-Islam wa-Ahl al-Shirk",
        "قاعدة عظيمة في الفرق بين عبادات أهل الإسلام والإيمان وعبادات أهل الشرك والنفاق",
    ),
    "0728IbnTaymiyya.QacidaFiAmwalSultaniyya": (
        "Qa'idah fi al-Amwal al-Sultaniyyah",
        "قاعدة في الأموال السلطانية",
    ),
    "0728IbnTaymiyya.QacidaFiInghimas": (
        "Qa'idah fi al-Inghimas fi al-'Aduww",
        "قاعدة في الانغماس في العدو وهل يباح",
    ),
    "0728IbnTaymiyya.QacidaFiMahabba": (
        "Qa'idah fi al-Mahabbah",
        "قاعدة في المحبة",
    ),
    "0728IbnTaymiyya.QacidaFiQitalKuffar": (
        "Qa'idah fi Qital al-Kuffar",
        "قاعدة في قتال الكفار",
    ),
    "0728IbnTaymiyya.QacidaFiSabr": (
        "Qa'idah fi al-Sabr",
        "قاعدة في الصبر",
    ),
    "0728IbnTaymiyya.QacidaHasanaFiBaqiyat": (
        "Qa'idah Hasanah fi al-Baqiyat al-Salihat",
        "قاعدة حسنة في الباقيات الصالحات",
    ),
    "0728IbnTaymiyya.QacidaJalila": (
        "Qa'idah Jalilah fi al-Tawassul wa-l-Wasilah",
        "التوسل والوسيلة",
    ),
    "0728IbnTaymiyya.QacidaJamicaFiTawhid": (
        "Qa'idah Jami'ah fi Tawhid Allah wa-Ikhlas al-'Amal",
        "قاعدة جامعة في توحيد الله وإخلاص الوجه والعمل له",
    ),
    "0728IbnTaymiyya.QacidaMukhtaciraFiWujubTaca": (
        "Qa'idah Mukhtasarah fi Wujub Ta'at Allah wa-Rasulihi",
        "قاعدة مختصرة في وجوب طاعة الله ورسوله وولاة الأمور",
    ),
    "0728IbnTaymiyya.QacidaTatadammanuDhikrMalabisNabi": (
        "Qa'idah fi Malabis al-Nabi wa-Silahihi wa-Dawabbihi",
        "قاعدة تتضمن ذكر ملابس النبي صلى الله عليه وسلم وسلاحه ودوابه",
    ),
    "0728IbnTaymiyya.QasidaTaiyyaFiQadar": (
        "al-Qasidah al-Ta'iyyah fi al-Qadar",
        "القصيدة التائية في القدر",
    ),
    "0728IbnTaymiyya.QawacidNuraniyya": (
        "al-Qawa'id al-Nuraniyyah al-Fiqhiyyah",
        "القواعد النورانية الفقهية",
    ),
    "0728IbnTaymiyya.RaddCalaAkhnai": (
        "al-Radd 'ala al-Akhna'i",
        "الرد على الأخنائي",
    ),
    "0728IbnTaymiyya.RaddCalaManQalaBiFanaJanna": (
        "al-Radd 'ala man Qala bi-Fana' al-Jannah wa-l-Nar",
        "الرد على من قال بفناء الجنة والنار",
    ),
    "0728IbnTaymiyya.RaddCalaMantiqiyyin": (
        "al-Radd 'ala al-Mantiqiyyin",
        "الرد على المنطقيين",
    ),
    "0728IbnTaymiyya.RaddCalaShadhili": (
        "al-Radd 'ala al-Shadhili",
        "الرد على الشاذلي في حزبيه",
    ),
    "0728IbnTaymiyya.RaddCalaSubki": (
        "al-Radd 'ala al-Subki fi Ta'liq al-Talaq",
        "الرد على السبكي في مسألة تعليق الطلاق",
    ),
    "0728IbnTaymiyya.RafcMalam": (
        "Raf' al-Malam 'an al-A'immah al-A'lam",
        "رفع الملام عن الأئمة الأعلام",
    ),
    "0728IbnTaymiyya.RasHusayn": (
        "Mas'alah fi Ra's al-Husayn",
        "رأس الحسين رضي الله عنه",
    ),
    "0728IbnTaymiyya.RasailWaFatawa": (
        "Rasa'il wa-Fatawa fi al-Fiqh",
        "كتب ورسائل وفتاوى ابن تيمية في الفقه",
    ),
    "0728IbnTaymiyya.RisalaAkmaliyya": (
        "al-Risalah al-Akmaliyyah",
        "الرسالة الأكملية في ما يجب لله من صفات الكمال",
    ),
    "0728IbnTaymiyya.RisalaBaclabakkiyya": (
        "al-Risalah al-Ba'labakkiyyah",
        "الرسالة البعلبكية",
    ),
    "0728IbnTaymiyya.RisalaCarshiyya": (
        "al-Risalah al-'Arshiyyah",
        "الرسالة العرشية",
    ),
    "0728IbnTaymiyya.RisalaFiCilmQiraat": (
        "Risalah fi 'Ilm al-Qira'at",
        "رسالة في علم القراءات",
    ),
    "0728IbnTaymiyya.RisalaFiDukhulJanna": (
        "Risalah fi Dukhul al-Jannah",
        "رسالة في دخول الجنة",
    ),
    "0728IbnTaymiyya.RisalaFiFadlKhulafaRashidin": (
        "Risalah fi Fadl al-Khulafa' al-Rashidin",
        "رسالة في فضل الخلفاء الراشدين",
    ),
    "0728IbnTaymiyya.RisalaFiLafzSunna": (
        "Risalah fi Lafz al-Sunnah fi al-Qur'an",
        "رسالة في لفظ السنة في القرآن",
    ),
    "0728IbnTaymiyya.RisalaFiMacnaKawnRabb": (
        "Risalah fi Ma'na Kawn al-Rabb 'Adilan",
        "رسالة في معنى كون الرب عادلا",
    ),
    "0728IbnTaymiyya.RisalaFiQunutAshya": (
        "Risalah fi Qunut al-Ashya'",
        "رسالة في قنوت الأشياء",
    ),
    "0728IbnTaymiyya.RisalaFiRaddCalaIbnCarabi": (
        "Risalah fi al-Radd 'ala Ibn 'Arabi",
        "رسالة في الرد على ابن عربي",
    ),
    "0728IbnTaymiyya.RisalaFiTahqiqMasalatCilmAllah": (
        "Risalah fi Tahqiq Mas'alat 'Ilm Allah",
        "رسالة في تحقيق مسألة علم الله",
    ),
    "0728IbnTaymiyya.RisalaFiTahqiqShukr": (
        "Risalah fi Tahqiq al-Shukr",
        "رسالة في تحقيق الشكر",
    ),
    "0728IbnTaymiyya.RisalaFiTahqiqTawakkul": (
        "Risalah fi Tahqiq al-Tawakkul",
        "رسالة في تحقيق التوكل",
    ),
    "0728IbnTaymiyya.RisalaFiUsulDin": (
        "Risalah fi Usul al-Din",
        "رسالة في أصول الدين",
    ),
    "0728IbnTaymiyya.RisalaFiWaIstacinuBiSabr": (
        "Risalah fi Qawlihi Ta'ala: Wasta'inu bi-l-Sabr",
        "رسالة في قوله تعالى واستعينوا بالصبر",
    ),
    "0728IbnTaymiyya.RisalaIlaSultan": (
        "Risalah ila al-Sultan al-Malik al-Nasir",
        "رسالة إلى السلطان الملك الناصري",
    ),
    "0728IbnTaymiyya.RisalaMadaniyya": (
        "al-Risalah al-Madaniyyah",
        "الرسالة المدنية في تحقيق المجاز والحقيقة",
    ),
    "0728IbnTaymiyya.RisalaQubrusiyya": (
        "al-Risalah al-Qubrusiyyah",
        "الرسالة القبرصية",
    ),
    "0728IbnTaymiyya.RisalaTadmuriyya": (
        "al-Risalah al-Tadmuriyyah",
        "الرسالة التدمرية",
    ),
    "0728IbnTaymiyya.Safadiyya": (
        "al-Safadiyyah",
        "الصفدية",
    ),
    "0728IbnTaymiyya.SarimMaslul": (
        "al-Sarim al-Maslul 'ala Shatim al-Rasul",
        "الصارم المسلول على شاتم الرسول",
    ),
    "0728IbnTaymiyya.SharhCaqidaIsfahaniyya": (
        "Sharh al-'Aqidah al-Isfahaniyyah",
        "شرح العقيدة الأصفهانية",
    ),
    "0728IbnTaymiyya.SharhCumdatFiqh": (
        "Sharh al-'Umdah fi al-Fiqh",
        "شرح العمدة في الفقه",
    ),
    "0728IbnTaymiyya.SharhHadithNuzul": (
        "Sharh Hadith al-Nuzul",
        "شرح حديث النزول",
    ),
    "0728IbnTaymiyya.ShubuhatHawlCaisha": (
        "Shubuhat Hawl 'A'ishah",
        "شبهات حول أم المؤمنين عائشة رضي الله عنها",
    ),
    "0728IbnTaymiyya.SiyasaSharciyya": (
        "al-Siyasah al-Shar'iyyah",
        "السياسة الشرعية",
    ),
    "0728IbnTaymiyya.SujudTilawa": (
        "Sujud al-Tilawah: Ma'anihi wa-Ahkamuhu",
        "سجود التلاوة معانيه وأحكامه",
    ),
    "0728IbnTaymiyya.SunnatJumca": (
        "Sunnat al-Jumu'ah",
        "سنة الجمعة",
    ),
    "0728IbnTaymiyya.TahqiqQawlFiMasalatCisa": (
        "Tahqiq al-Qawl fi Mas'alat 'Isa Kalimat Allah",
        "تحقيق القول في مسألة عيسى كلمة الله والقرآن كلام الله",
    ),
    "0728IbnTaymiyya.TahrimAqsam": (
        "Tahrim al-Aqsam",
        "تحريم الأقسام والعزائم",
    ),
    "0728IbnTaymiyya.TanbihRajulCaqil": (
        "Tanbih al-Rajul al-'Aqil 'ala Tamwih al-Jadal al-Batil",
        "تنبيه الرجل العاقل على تمويه الجدل الباطل",
    ),
    "0728IbnTaymiyya.Tawba": (
        "Risalah fi al-Tawbah",
        "رسالة في التوبة",
    ),
    "0728IbnTaymiyya.Tisciniyya": (
        "al-Tis'iniyyah",
        "التسعينية",
    ),
    "0728IbnTaymiyya.TuhfaCiraqiyya": (
        "al-Tuhfah al-'Iraqiyyah fi al-A'mal al-Qalbiyyah",
        "التحفة العراقية",
    ),
    "0728IbnTaymiyya.WasitaBaynaHaqqWaKhalq": (
        "al-Wasitah bayna al-Haqq wa-l-Khalq",
        "الواسطة بين الحق والخلق",
    ),
    "0728IbnTaymiyya.WasiyyaKubra": (
        "al-Wasiyyah al-Kubra",
        "الوصية الكبرى",
    ),
    "0728IbnTaymiyya.WasiyyaSughra": (
        "al-Wasiyyah al-Sughra",
        "الوصية الصغرى",
    ),
    "0728IbnTaymiyya.ZiyaratQubur": (
        "Ziyarat al-Qubur",
        "زيارة القبور",
    ),
    "0728IbnTaymiyya.ZuhdWaWarac": (
        "al-Zuhd wa-l-Wara' wa-l-'Ibadah",
        "الزهد والورع والعبادة",
    ),
}
