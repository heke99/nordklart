"""Validate only the in-memory local synthetic responses. Return no values from the payloads."""
import json
import sys
from jsonschema import Draft202012Validator

def evaluate(schema,body):
    if not schema or not any(k in schema for k in ('type','properties','oneOf','anyOf','allOf','required','items','enum')):
        return 'OPEN'
    # External references are outside the scope of this offline comparison.
    if '"$ref"' in json.dumps(schema):
        return 'REF'
    error=next(Draft202012Validator(schema).iter_errors(body),None)
    if not error:
        return 'PASS'
    return 'FAIL '+error.validator

def check(entry):
    schema, body = entry
    return [evaluate(schema,body),evaluate(schema,body.get('data'))]
if __name__ == '__main__':
    print(json.dumps([check(entry) for entry in json.load(sys.stdin)]))
