"""Courses for the other supported learning languages: Spanish, French, Italian, Japanese, English (for Hindi, Kannada, Tamil and Telugu
speakers) and the beginner courses for the Indian and international languages added to the catalogue. Each language file is written for
that language; see content_builder.py for how the lesson tables become exercises."""
from app.seed import (
    content_ar, content_as, content_bn, content_en, content_es, content_fr, content_gu, content_hi, content_it, content_ja,
    content_kn, content_ko, content_kok, content_ml, content_mr, content_or, content_pa, content_pt, content_ru, content_sa,
    content_ta, content_te, content_ur, content_zh,
)

OTHER_COURSES = [
    content_es.BUNDLE, content_fr.BUNDLE, content_it.BUNDLE, content_ja.BUNDLE, content_en.BUNDLE,
    content_hi.BUNDLE, content_kn.BUNDLE, content_ta.BUNDLE, content_te.BUNDLE,
    content_ml.BUNDLE, content_bn.BUNDLE, content_mr.BUNDLE, content_gu.BUNDLE,
    content_pa.BUNDLE, content_or.BUNDLE, content_ur.BUNDLE, content_as.BUNDLE, content_sa.BUNDLE, content_kok.BUNDLE,
    content_ko.BUNDLE, content_zh.BUNDLE, content_pt.BUNDLE, content_ar.BUNDLE, content_ru.BUNDLE,
]
