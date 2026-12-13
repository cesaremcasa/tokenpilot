# Coding benchmark audit

Matched pairs require both arms to pass all equal, nonzero checks, have calls with the same actual provider and model, and have no error. Reductions use matched pairs only; negative reductions indicate increases. Pass coverage includes all planned checks. Missing charges remain unknown.

### Strategy: batch

- Attempts: 16 arms in 8 pairs; failed arms 2; unavailable arms 6; unmatched pairs 5.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 62.50% (440/704 checks); candidate 49.86% (351/704 checks).
- Unmatched spend with reported usage only, baseline $0.003203572, candidate $0.001804476.
- Matched pairs: 3; total tokens: baseline 12244, candidate 8431, reduction 31.14%; token increases: 0 pairs.
- Matched USD: baseline $0.0537485, candidate $0.0350686, reduction 34.75%; cost increases: 0 pairs.

### Strategy: batch / Model: anthropic/claude-haiku-5.5

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 99.43% (175/176 checks).
- Unmatched spend with reported usage only, baseline $0.0023185, candidate $0.0013551.
- Matched pairs: 1; total tokens: baseline 5185, candidate 3438, reduction 33.69%; token increases: 0 pairs.
- Matched USD: baseline $0.0021185, candidate $0.0013146, reduction 37.95%; cost increases: 0 pairs.

### Strategy: batch / Model: anthropic/claude-sonnet-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 7059, candidate 4993, reduction 29.27%; token increases: 0 pairs.
- Matched USD: baseline $0.051630, candidate $0.033754, reduction 34.62%; cost increases: 0 pairs.

### Strategy: batch / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: batch / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 2; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 50.00% (88/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline $0.000885072, candidate $0.000449376.
- No comparable usage.

### Strategy: calibrated-batch

- Attempts: 8 arms in 4 pairs; failed arms 3; unavailable arms 0; unmatched pairs 3.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (350/352 checks); candidate 99.72% (351/352 checks).
- Unmatched spend with reported usage only, baseline $0.001453888, candidate $0.00084068.
- Matched pairs: 1; total tokens: baseline 2191, candidate 1440, reduction 34.28%; token increases: 0 pairs.
- Matched USD: baseline $0.000211944, candidate $0.00012036, reduction 43.21%; cost increases: 0 pairs.

### Strategy: calibrated-batch / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 98.86% (174/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.001261528, candidate $0.00070952.
- No comparable usage.

### Strategy: calibrated-batch / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 99.43% (175/176 checks).
- Unmatched spend with reported usage only, baseline $0.000192360, candidate $0.00013116.
- Matched pairs: 1; total tokens: baseline 2191, candidate 1440, reduction 34.28%; token increases: 0 pairs.
- Matched USD: baseline $0.000211944, candidate $0.00012036, reduction 43.21%; cost increases: 0 pairs.

### Strategy: calibrated-context

- Attempts: 8 arms in 4 pairs; failed arms 3; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 95.17% (335/352 checks); candidate 99.72% (351/352 checks).
- Unmatched spend with reported usage only, baseline $0.000616600, candidate $0.000498574.
- Matched pairs: 2; total tokens: baseline 7551, candidate 3973, reduction 47.38%; token increases: 0 pairs.
- Matched USD: baseline $0.000675112, candidate $0.000594574, reduction 11.93%; cost increases: 0 pairs.

### Strategy: calibrated-context / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (175/176 checks); candidate 99.43% (175/176 checks).
- Unmatched spend with reported usage only, baseline $0.000438976, candidate $0.000364606.
- Matched pairs: 1; total tokens: baseline 3628, candidate 2017, reduction 44.40%; token increases: 0 pairs.
- Matched USD: baseline $0.00048928, candidate $0.00046291, reduction 5.39%; cost increases: 0 pairs.

### Strategy: calibrated-context / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 90.91% (160/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.000177624, candidate $0.000133968.
- Matched pairs: 1; total tokens: baseline 3923, candidate 1956, reduction 50.14%; token increases: 0 pairs.
- Matched USD: baseline $0.000185832, candidate $0.000131664, reduction 29.15%; cost increases: 0 pairs.

### Strategy: calibrated-instructions

- Attempts: 8 arms in 4 pairs; failed arms 4; unavailable arms 0; unmatched pairs 3.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.72% (351/352 checks); candidate 93.47% (329/352 checks).
- Unmatched spend with reported usage only, baseline $0.000841016, candidate $0.000897952.
- Matched pairs: 1; total tokens: baseline 1451, candidate 1201, reduction 17.23%; token increases: 0 pairs.
- Matched USD: baseline $0.000121944, candidate $0.000109104, reduction 10.53%; cost increases: 0 pairs.

### Strategy: calibrated-instructions / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 3; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (175/176 checks); candidate 96.02% (169/176 checks).
- Unmatched spend with reported usage only, baseline $0.00071720, candidate $0.000780784.
- No comparable usage.

### Strategy: calibrated-instructions / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 90.91% (160/176 checks).
- Unmatched spend with reported usage only, baseline $0.000123816, candidate $0.000117168.
- Matched pairs: 1; total tokens: baseline 1451, candidate 1201, reduction 17.23%; token increases: 0 pairs.
- Matched USD: baseline $0.000121944, candidate $0.000109104, reduction 10.53%; cost increases: 0 pairs.

### Strategy: calibrated-reasoning

- Attempts: 8 arms in 4 pairs; failed arms 2; unavailable arms 1; unmatched pairs 3.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 58.52% (206/352 checks); candidate 100.00% (352/352 checks).
- Unmatched spend with reported usage only, baseline $0.001720284, candidate $0.000595288.
- Matched pairs: 1; total tokens: baseline 3035, candidate 1349, reduction 55.55%; token increases: 0 pairs.
- Matched USD: baseline $0.001128972, candidate $0.00033292, reduction 70.51%; cost increases: 0 pairs.

### Strategy: calibrated-reasoning / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 1; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 50.00% (88/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.001452972, candidate $0.00033916.
- Matched pairs: 1; total tokens: baseline 3035, candidate 1349, reduction 55.55%; token increases: 0 pairs.
- Matched USD: baseline $0.001128972, candidate $0.00033292, reduction 70.51%; cost increases: 0 pairs.

### Strategy: calibrated-reasoning / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 67.05% (118/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.000267312, candidate $0.000256128.
- No comparable usage.

### Strategy: calibrated-tools

- Attempts: 8 arms in 4 pairs; failed arms 4; unavailable arms 0; unmatched pairs 3.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 71.02% (250/352 checks); candidate 99.43% (350/352 checks).
- Unmatched spend with reported usage only, baseline $0.000761302, candidate $0.000667806.
- Matched pairs: 1; total tokens: baseline 2907, candidate 1866, reduction 35.81%; token increases: 0 pairs.
- Matched USD: baseline $0.000414886, candidate $0.000357006, reduction 13.95%; cost increases: 0 pairs.

### Strategy: calibrated-tools / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 90.91% (160/176 checks); candidate 98.86% (174/176 checks).
- Unmatched spend with reported usage only, baseline $0.000447526, candidate $0.000397326.
- Matched pairs: 1; total tokens: baseline 2907, candidate 1866, reduction 35.81%; token increases: 0 pairs.
- Matched USD: baseline $0.000414886, candidate $0.000357006, reduction 13.95%; cost increases: 0 pairs.

### Strategy: calibrated-tools / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 51.14% (90/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.000313776, candidate $0.000270480.
- No comparable usage.

### Strategy: context

- Attempts: 16 arms in 8 pairs; failed arms 1; unavailable arms 8; unmatched pairs 5.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 49.86% (351/704 checks); candidate 50.00% (352/704 checks).
- Unmatched spend with reported usage only, baseline $0.0015776, candidate $0.0012528.
- Matched pairs: 3; total tokens: baseline 20121, candidate 10520, reduction 47.72%; token increases: 0 pairs.
- Matched USD: baseline $0.0512566, candidate $0.0377603, reduction 26.33%; cost increases: 0 pairs.

### Strategy: context / Model: anthropic/claude-haiku-5.5

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (175/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.0015776, candidate $0.0012528.
- Matched pairs: 1; total tokens: baseline 7298, candidate 3995, reduction 45.26%; token increases: 0 pairs.
- Matched USD: baseline $0.0016826, candidate $0.0012783, reduction 24.03%; cost increases: 0 pairs.

### Strategy: context / Model: anthropic/claude-sonnet-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 12823, candidate 6525, reduction 49.11%; token increases: 0 pairs.
- Matched USD: baseline $0.049574, candidate $0.036482, reduction 26.41%; cost increases: 0 pairs.

### Strategy: context / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: context / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: instructions

- Attempts: 16 arms in 8 pairs; failed arms 0; unavailable arms 8; unmatched pairs 4.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 50.00% (352/704 checks); candidate 50.00% (352/704 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 4; total tokens: baseline 11955, candidate 10483, reduction 12.31%; token increases: 0 pairs.
- Matched USD: baseline $0.0364547, candidate $0.035249, reduction 3.31%; cost increases: 1 pairs.

### Strategy: instructions / Model: anthropic/claude-haiku-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 6959, candidate 5998, reduction 13.81%; token increases: 0 pairs.
- Matched USD: baseline $0.0026707, candidate $0.002399, reduction 10.17%; cost increases: 0 pairs.

### Strategy: instructions / Model: anthropic/claude-sonnet-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 4996, candidate 4485, reduction 10.23%; token increases: 0 pairs.
- Matched USD: baseline $0.033784, candidate $0.03285, reduction 2.76%; cost increases: 1 pairs.

### Strategy: instructions / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: instructions / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: reasoning

- Attempts: 16 arms in 8 pairs; failed arms 5; unavailable arms 2; unmatched pairs 5.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 66.48% (468/704 checks); candidate 72.59% (511/704 checks).
- Unmatched spend with reported usage only, baseline $0.002926836, candidate $0.002875968.
- Matched pairs: 3; total tokens: baseline 7030, candidate 6761, reduction 3.83%; token increases: 0 pairs.
- Matched USD: baseline $0.0229966, candidate $0.0214941, reduction 6.53%; cost increases: 0 pairs.

### Strategy: reasoning / Model: anthropic/claude-haiku-5.5

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 0; unmatched pairs 1.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (175/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline $0.0011486, candidate $0.0011181.
- Matched pairs: 1; total tokens: baseline 3234, candidate 3109, reduction 3.87%; token increases: 0 pairs.
- Matched USD: baseline $0.0012126, candidate $0.0011501, reduction 5.15%; cost increases: 0 pairs.

### Strategy: reasoning / Model: anthropic/claude-sonnet-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 3796, candidate 3652, reduction 3.79%; token increases: 0 pairs.
- Matched USD: baseline $0.021784, candidate $0.020344, reduction 6.61%; cost increases: 0 pairs.

### Strategy: reasoning / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 2; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline $0.0014755, candidate $0.001452972.
- No comparable usage.

### Strategy: reasoning / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 2; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 66.48% (117/176 checks); candidate 90.34% (159/176 checks).
- Unmatched spend with reported usage only, baseline $0.000302736, candidate $0.000304896.
- No comparable usage.

### Strategy: tools

- Attempts: 16 arms in 8 pairs; failed arms 4; unavailable arms 6; unmatched pairs 6.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 49.86% (351/704 checks); candidate 62.22% (438/704 checks).
- Unmatched spend with reported usage only, baseline $0.0030570, candidate $0.003631704.
- Matched pairs: 2; total tokens: baseline 9567, candidate 6504, reduction 32.02%; token increases: 0 pairs.
- Matched USD: baseline $0.04271, candidate $0.036496, reduction 14.55%; cost increases: 0 pairs.

### Strategy: tools / Model: anthropic/claude-haiku-5.5

- Attempts: 4 arms in 2 pairs; failed arms 3; unavailable arms 0; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 99.43% (175/176 checks); candidate 98.86% (174/176 checks).
- Unmatched spend with reported usage only, baseline $0.0030570, candidate $0.0027618.
- No comparable usage.

### Strategy: tools / Model: anthropic/claude-sonnet-5.5

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 0; unmatched pairs 0.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 100.00% (176/176 checks); candidate 100.00% (176/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- Matched pairs: 2; total tokens: baseline 9567, candidate 6504, reduction 32.02%; token increases: 0 pairs.
- Matched USD: baseline $0.04271, candidate $0.036496, reduction 14.55%; cost increases: 0 pairs.

### Strategy: tools / Model: deepseek/deepseek-v4.1-flash

- Attempts: 4 arms in 2 pairs; failed arms 0; unavailable arms 4; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 0.00% (0/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate n/a.
- No comparable usage.

### Strategy: tools / Model: qwen/qwen4-35b-a3b

- Attempts: 4 arms in 2 pairs; failed arms 1; unavailable arms 2; unmatched pairs 2.
- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline 0.00% (0/176 checks); candidate 50.00% (88/176 checks).
- Unmatched spend with reported usage only, baseline n/a, candidate $0.000869904.
- No comparable usage.
