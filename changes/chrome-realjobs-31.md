- **Seven more real jobs are tested in the extension's own runs.**
  - A required checkbox left unticked is refused by the page's own check, and nothing goes.
  - Of two named submit buttons, the one pressed sends its own name and value.
  - A field with no name sends nothing.
  - A GET form sends its entries in place of its action's own query, and an action's fragment never reaches the site.
  - A form with no action goes to the page's own address, its old query replaced.
  - A dialog's own form closes the dialog and sends nothing.

  No change to what the extension does.
