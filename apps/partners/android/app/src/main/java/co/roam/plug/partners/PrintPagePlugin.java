package co.roam.plug.partners;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** window.print() does nothing in a web view: this opens Android's own print window for the page as it is now. */
@CapacitorPlugin(name = "PrintPage")
public class PrintPagePlugin extends Plugin {

    /** paper: "letter", or "label" for one 2 x 1 inch label. Android doesn't read the size written in the page. */
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Roam Plug Partners");
        boolean label = "label".equals(call.getString("paper", "letter"));
        getActivity().runOnUiThread(() -> {
            try {
                WebView view = getBridge().getWebView();
                PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintAttributes.MediaSize paper = label
                    ? new PrintAttributes.MediaSize("roam_label_2x1", "Label 2 x 1 in", 2000, 1000)
                    : PrintAttributes.MediaSize.NA_LETTER;
                printer.print(
                    name,
                    view.createPrintDocumentAdapter(name),
                    new PrintAttributes.Builder().setMediaSize(paper).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build()
                );
                call.resolve();
            } catch (Exception e) {
                call.reject("Printing did not start", e);
            }
        });
    }
}
