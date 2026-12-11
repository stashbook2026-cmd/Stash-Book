package com.stashbook.billing;

import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        
        try {
            WebView webView = this.getBridge() != null ? this.getBridge().getWebView() : null;
            if (webView != null) {
                // 1. Native DownloadListener for Android DownloadManager
                webView.setDownloadListener(new DownloadListener() {
                    @Override
                    public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
                        try {
                            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                            request.setMimeType(mimeType != null && !mimeType.isEmpty() ? mimeType : "application/pdf");
                            String cookies = CookieManager.getInstance().getCookie(url);
                            if (cookies != null) {
                                request.addRequestHeader("cookie", cookies);
                            }
                            request.addRequestHeader("User-Agent", userAgent);
                            request.setDescription("Downloading StashBook document...");
                            String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                            request.setTitle(filename);
                            request.allowScanningByMediaScanner();
                            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                            if (dm != null) {
                                dm.enqueue(request);
                                Toast.makeText(getApplicationContext(), "Downloading " + filename + "...", Toast.LENGTH_SHORT).show();
                            }
                        } catch (Exception ex) {
                            Toast.makeText(getApplicationContext(), "Download error: " + ex.getMessage(), Toast.LENGTH_SHORT).show();
                        }
                    }
                });

                // 2. Native Android PrintManager & File Saving Interface
                webView.addJavascriptInterface(new Object() {
                    @JavascriptInterface
                    public void print(final String documentName) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                                    if (printManager != null && getBridge() != null && getBridge().getWebView() != null) {
                                        String jobName = (documentName != null && !documentName.isEmpty()) ? documentName : "StashBook_Document";
                                        PrintDocumentAdapter printAdapter = getBridge().getWebView().createPrintDocumentAdapter(jobName);
                                        printManager.print(jobName, printAdapter, new PrintAttributes.Builder().build());
                                    }
                                } catch (Exception e) {
                                    e.printStackTrace();
                                }
                            }
                        });
                    }

                    @JavascriptInterface
                    public void saveBase64File(final String base64Data, final String filename, final String mimeType) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    byte[] fileBytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
                                    java.io.File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                                    if (!downloadsDir.exists()) {
                                        downloadsDir.mkdirs();
                                    }
                                    java.io.File targetFile = new java.io.File(downloadsDir, filename);
                                    java.io.FileOutputStream fos = new java.io.FileOutputStream(targetFile);
                                    fos.write(fileBytes);
                                    fos.flush();
                                    fos.close();

                                    android.media.MediaScannerConnection.scanFile(
                                        getApplicationContext(),
                                        new String[] { targetFile.getAbsolutePath() },
                                        new String[] { mimeType != null ? mimeType : "*/*" },
                                        null
                                    );
                                    Toast.makeText(getApplicationContext(), "Saved " + filename + " to Downloads!", Toast.LENGTH_LONG).show();
                                } catch (Exception e) {
                                    Toast.makeText(getApplicationContext(), "Save error: " + e.getMessage(), Toast.LENGTH_SHORT).show();
                                }
                            }
                        });
                    }

                    @JavascriptInterface
                    public void openExternal(final String url) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url));
                                    startActivity(intent);
                                } catch (Exception e) {
                                    e.printStackTrace();
                                }
                            }
                        });
                    }
                }, "AndroidNativePrint");
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
