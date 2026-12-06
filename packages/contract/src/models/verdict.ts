/** Providers map numeric eJudge run statuses to these submission verdicts.
Source: https://github.com/blackav/ejudge/blob/v3.14.0/include/ejudge/runlog.h#L28-L72

0 OK, 1 CE, 2 RT, 3 TL, 4 PE, 5 WA, 6 CF (checker failure), 7 PT, 8 AC (accepted for testing),
9 IG, 10 DQ, 11 PENDING (awaiting action, with no guaranteed transition), 12 ML, 13 SV, 14 ST (style), 15 WT (wall time),
16 PR (pending review), 17 RJ, 18 SK, 19 SY (synchronization failure), 23 SM (summoned).
96 RUN, 97 COMPILED, 98 COMPILING, 99 Q (available for judging).
Providers omit non-submissions (20–22) and internal full rejudge (95).
Preserve unfamiliar numeric codes so a newer judge cannot break the run list.
*/
export type Verdict =
  | { readonly kind: "unknown"; readonly code: number }
  | {
      readonly kind:
        | "AC"
        | "CE"
        | "CF"
        | "COMPILED"
        | "COMPILING"
        | "DQ"
        | "IG"
        | "ML"
        | "OK"
        | "PE"
        | "PENDING"
        | "PR"
        | "PT"
        | "Q"
        | "RJ"
        | "RT"
        | "RUN"
        | "SK"
        | "SM"
        | "ST"
        | "SV"
        | "SY"
        | "TL"
        | "WA"
        | "WT";
    };
