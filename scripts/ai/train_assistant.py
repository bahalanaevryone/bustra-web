"""Fit a small local intent classifier; evaluation concerns language only, never ETA accuracy."""
import hashlib
import json
from pathlib import Path
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.metrics import accuracy_score, classification_report
from sklearn.naive_bayes import MultinomialNB

root=Path(__file__).resolve().parents[2]
source=Path(__file__).with_name("assistant-intents.json")
data=json.loads(source.read_text(encoding="utf-8"))
train=[(text,intent) for intent,texts in data["train"].items() for text in texts]
test=[(text,intent) for intent,texts in data["test"].items() for text in texts]
assert not {t.lower() for t,_ in train} & {t.lower() for t,_ in test}
vectorizer=CountVectorizer(ngram_range=(1,2),token_pattern=r"(?u)\b[a-z0-9]+\b")
x=vectorizer.fit_transform([t for t,_ in train])
model=MultinomialNB(alpha=1).fit(x,[i for _,i in train])
xt=vectorizer.transform([t for t,_ in test])
predicted=model.predict(xt)
accuracy=float(accuracy_score([i for _,i in test],predicted))
report=classification_report([i for _,i in test],predicted,output_dict=True,zero_division=0)
if accuracy<0.8 or any(report[i]["recall"]<0.5 for i in model.classes_):
    raise ValueError("Intent classifier failed the separate authored language test.")
artifact=dict(schema_version=1,algorithm="MultinomialNB",data_kind="authored_language_examples",version="intent-"+hashlib.sha256(source.read_bytes()).hexdigest()[:12],classes=model.classes_.tolist(),vocabulary=vectorizer.vocabulary_,feature_log_prob=model.feature_log_prob_.tolist(),class_log_prior=model.class_log_prior_.tolist(),minimum_score=0.55,minimum_margin=0.15,metrics=dict(training_examples=len(train),test_examples=len(test),authored_test_accuracy=accuracy,limitation="Small hand-authored language test, not field accuracy or calibrated confidence."),validation_cases=[dict(text=text,intent=str(p),scores=model.predict_proba(vectorizer.transform([text]))[0].tolist()) for (text,_),p in zip(test,predicted)])
# Convert numpy integer vocabulary indices before portable JSON export.
artifact["vocabulary"]={term:int(index) for term,index in artifact["vocabulary"].items()}
(root/"src/features/eta/assistant-model.json").write_text(json.dumps(artifact,separators=(',',':'),allow_nan=False)+"\n",encoding="utf-8")
print(json.dumps(artifact["metrics"]))
