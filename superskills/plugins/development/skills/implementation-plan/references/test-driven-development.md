# Test-driven development

Use when the plan, or the work that follows it, is test-first: each behavior
gets a failing test before the code that makes it pass.

## Red-green-refactor

1. **Red**: write one test for the next behavior. Run it and watch it fail
   for the right reason: the behavior is missing, not because the test is
   broken. If it fails for the wrong reason, fix the test.
2. **Green**: write the smallest code that makes the test pass.
3. **Refactor**: clean up the code just written, with the test guarding the
   behavior. Re-run after every refactor step.

One behavior per cycle: a test that covers five behaviors at once cannot say
which one broke. Code written before its test has never been seen to be
tested; rewrite it from the test rather than fitting a test around it.
Throwaway prototypes, generated code and plain configuration are the usual
exceptions; name them in the plan when they apply.

## Bugfixes

A bugfix starts with a test that reproduces the bug and fails. The fix is done
when that test passes and the existing suite still passes. A fix whose
reproduction test was never seen failing is unproven: the test may pass for a
reason unrelated to the fix.

## What counts as a test

A test asserts observable behavior with a deterministic outcome: given this
input, this output or state change. A test that only asserts the code runs, or
mirrors the implementation line by line, does not count.

## In a plan

Each task names its test and the failure that test shows before the task
starts; a task without a named test has no completion check. Order tasks so
the red step of the riskiest behavior comes first.
