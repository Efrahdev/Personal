/* Presentation from Efrahdev/budget afdaf227, index.html lines 2300–2363. No legacy API or data. */
export const entryMarkup=`<dialog id="entry-dialog" aria-labelledby="entryTitle"><svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><symbol id="entry-i-cal" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></symbol><symbol id="entry-i-bell" viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></symbol></svg>
<div class="scrim" id="entryScrim">
  <form class="sheet" id="entryForm" data-form="entry" novalidate>
    <h3 id="entryTitle" tabindex="-1">Add entry</h3>
    <div class="field" data-focus="eAmt"><span id="eAmtLbl">Amount</span>
      <div class="amtbox">
        <div id="eAmt" class="tbox amount-in" role="textbox" aria-labelledby="eAmtLbl" inputmode="text" enterkeyhint="next" autocorrect="off" spellcheck="false" data-placeholder="0"></div>
        <button type="button" id="eAmtCalc" data-calc="=" title="Work it out" aria-live="polite"></button>
      </div>
    </div>
    <div class="field"><span id="eCatLbl">Category</span>
      <div class="chips gridchips" id="eCatChips" role="group" aria-labelledby="eCatLbl"></div>
      
      <select id="eCat" hidden aria-hidden="true" tabindex="-1"></select>
      <small id="eCatShow"></small>
      <div id="eDiscTagBox" hidden><span class="sublbl">Tag</span><div class="chips gridchips" id="eDiscTags" role="group" aria-label="Discretionary tag"></div></div>
    </div>
    <div class="field" data-focus="eNote"><span id="eNoteLbl">Note</span><div id="eNote" class="tbox" role="textbox" aria-labelledby="eNoteLbl" inputmode="text" enterkeyhint="done" data-placeholder="What was it? (optional)"></div></div>
    <div class="field"><span id="ePayLbl">Paid with</span>
      <div class="seg seg3" id="ePaySeg" role="group" aria-labelledby="ePayLbl">
        <button type="button" class="segb" data-act="e-pay" data-v="cash" aria-pressed="false">Cash</button><button type="button" class="segb" data-act="e-pay" data-v="bank" aria-pressed="true">Bank</button><button type="button" class="segb" data-act="e-pay" data-v="card" aria-pressed="false">Card</button>
      </div>
      <div class="chips gridchips wide" id="ePayChips" role="group" aria-label="Which one" hidden></div>
      <div id="ePayCardBox" hidden><span class="sublbl">Card being paid</span><div class="chips gridchips wide" id="ePayCardChips" role="group" aria-label="Card being paid"></div></div>
      <div id="eInvBox" hidden><span class="sublbl">Into which investment</span><div class="chips gridchips wide" id="eInvChips" role="group" aria-label="Into which investment"></div></div>
      <small id="ePayHint"></small>
    </div>
    <div class="field"><span id="eDateLbl">Date</span>
      <div class="seg seg3" id="eDateSeg" role="group" aria-labelledby="eDateLbl">
        <button type="button" class="segb" data-act="e-date" data-d="0" aria-pressed="true">Today</button><button type="button" class="segb" data-act="e-date" data-d="-1" aria-pressed="false">Yesterday</button><button type="button" class="segb" data-act="e-cal" id="eCalBtn" aria-pressed="false"><svg class="ic" aria-hidden="true"><use href="#entry-i-cal"/></svg>Other day</button>
      </div>
      <input id="eDate" type="hidden"><input id="eDatePick" type="date" class="pick" tabindex="-1" aria-hidden="true">
    </div>
    <div class="field erem" id="eRemF"><label class="ck-line"><input id="eRemOn" type="checkbox"> <span><svg class="ic" aria-hidden="true"><use href="#entry-i-bell"/></svg> Remind me</span></label>
      <div id="eRemBox" hidden>
        <div class="erem-g">
          <label class="erem-w"><span class="sublbl">When</span><select id="eRemWhen" aria-label="When to remind">
            <option value="7">In 7 days</option><option value="15">In 15 days</option><option value="30">In 30 days</option><option value="60" selected>In 60 days</option><option value="90">In 90 days</option><option value="180">In 180 days</option><option value="365">In 365 days</option><option value="date">On a date…</option></select></label>
          <label class="erem-d" id="eRemDateF" hidden><span class="sublbl">Date</span><input id="eRemDate" type="date" aria-label="Reminder date"></label>
        </div>
        <span class="sublbl" id="eRemTagLbl">Reminder tag</span><div id="eRemTag" class="tbox" role="textbox" aria-labelledby="eRemTagLbl" inputmode="text" enterkeyhint="done" data-placeholder="Electricity, insurance…"></div>
        <small id="eRemShow" aria-live="polite"></small>
      </div></div>
    <details class="emore" id="eMore"><summary>More: for whom, tag, refund</summary>
      <div class="two" style="margin-top:10px">
        <div class="field" data-focus="eMember"><span id="eMemberLbl">For whom</span><div id="eMember" class="tbox" role="textbox" aria-labelledby="eMemberLbl" inputmode="text" enterkeyhint="done" data-placeholder=""></div></div>
        <div class="field" data-focus="eTag"><span id="eTagLbl">Tag</span><div id="eTag" class="tbox" role="textbox" aria-labelledby="eTagLbl" inputmode="text" enterkeyhint="done" data-placeholder="Trip, one-off"></div></div>
      </div>
      <label class="ck-line" style="margin-top:8px"><input id="eRefund" type="checkbox"> <span id="eRefundLbl">This is a refund (reduces spending in its category)</span></label>
    </details>
    <div class="err" id="eErr" role="alert" hidden></div>
    <div class="sheet-actions entryfoot">
      <div class="calcrow" role="group" aria-label="Calculator">
        <button type="button" class="calcb" data-calc="÷" aria-label="Divide">÷</button><button type="button" class="calcb" data-calc="+" aria-label="Plus">+</button><button type="button" class="calcb" data-calc="-" aria-label="Minus">−</button><button type="button" class="calcb" data-calc="×" aria-label="Times">×</button>
      </div>
      <button type="button" class="btn danger left" id="eDel" hidden>Delete</button>
      <button type="button" class="btn ghost" data-act="close-entry">Cancel</button>
      <button type="button" class="btn" id="eAgain">Add another</button>
      <button type="submit" class="btn primary" id="eSave">Save</button>
    </div>
  </form>
</div>
</dialog>`;
