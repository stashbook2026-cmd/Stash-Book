import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ActivityIndicator,
  BackHandler,
  Platform,
  TouchableOpacity,
  TextInput,
  Modal,
  SafeAreaView,
  StatusBar,
  Linking
} from 'react-native';
import { WebView } from 'react-native-webview';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';

const PRODUCTION_URL = 'https://stashbook-app.vercel.app';

export default function App() {
  const webViewRef = useRef(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorOccurred, setErrorOccurred] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Directly and unconditionally load the live production Vercel URL
  const defaultUrl = PRODUCTION_URL;

  const [activeUrl, setActiveUrl] = useState(defaultUrl);
  const [inputUrl, setInputUrl] = useState(defaultUrl);

  // Hardware back button support for Android
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const onBackPress = () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true; // handled
      }
      return false; // let system handle (exit)
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [canGoBack]);

  const handleSaveUrl = () => {
    let clean = inputUrl.trim();
    if (!clean) {
      clean = PRODUCTION_URL;
    } else if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = 'https://' + clean;
    }
    setActiveUrl(clean);
    setInputUrl(clean);
    setShowConfigModal(false);
    setErrorOccurred(false);
    setLoading(true);
  };

  const handleResetToProduction = () => {
    setActiveUrl(PRODUCTION_URL);
    setInputUrl(PRODUCTION_URL);
    setShowConfigModal(false);
    setErrorOccurred(false);
    setLoading(true);
  };

  const handleShouldStartLoadWithRequest = (request) => {
    const { url } = request;
    if (!url) return true;

    // Delegate external protocols, WhatsApp, and PDF downloads to native Android OS
    if (
      url.startsWith('whatsapp:') ||
      url.startsWith('whatsapp://') ||
      url.startsWith('intent:') ||
      url.startsWith('mailto:') ||
      url.startsWith('tel:') ||
      url.includes('api.whatsapp.com') ||
      url.includes('wa.me') ||
      url.includes('/api/documents/pdf') ||
      url.includes('/api/documents/csv') ||
      url.endsWith('.apk') ||
      url.endsWith('.pdf') ||
      url.endsWith('.csv')
    ) {
      let target = url;
      if (url.startsWith('intent:')) {
        const match = url.match(/intent:\/\/(.*?)#Intent/);
        if (match && match[1]) {
          target = 'https://' + match[1];
        } else {
          const directMatch = url.match(/intent:(https?:\/\/.*?)#Intent/);
          if (directMatch && directMatch[1]) {
            target = directMatch[1];
          }
        }
      }
      Linking.openURL(target).catch((err) => console.warn('[StashBook] Cannot open external URL:', err));
      return false;
    }

    return true;
  };

  return (
    <SafeAreaView style={styles.container}>
      <ExpoStatusBar style="light" backgroundColor="#0B0F19" />

      {/* Main StashBook WebView */}
      <WebView
        ref={webViewRef}
        source={{ uri: activeUrl }}
        style={styles.webview}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        allowsInlineMediaPlayback={true}
        mediaPlaybackRequiresUserAction={false}
        originWhitelist={['*']}
        mixedContentMode="always"
        thirdPartyCookiesEnabled={true}
        sharedCookiesEnabled={true}
        cacheEnabled={false}
        cacheMode="LOAD_NO_CACHE"
        incognito={true}
        pullToRefreshEnabled={true}
        allowsBackForwardNavigationGestures={true}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        textZoom={100}
        allowFileAccess={true}
        allowFileAccessFromFileURLs={true}
        allowUniversalAccessFromFileURLs={true}
        javaScriptCanOpenWindowsAutomatically={true}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
        renderError={() => <View style={styles.errorBackground} />}
        onNavigationStateChange={(navState) => {
          setCanGoBack(navState.canGoBack);
        }}
        onLoadStart={() => {
          setLoading(true);
          setErrorOccurred(false);
        }}
        onLoadEnd={() => {
          setLoading(false);
        }}
        onError={(syntheticEvent) => {
          const { nativeEvent } = syntheticEvent;
          console.warn('[StashBook WebView Error]', nativeEvent);
          setLoading(false);
          setErrorOccurred(true);
        }}
      />

      {/* Initial Loading Overlay */}
      {loading && !errorOccurred && (
        <View style={styles.loaderOverlay}>
          <ActivityIndicator size="large" color="#10B981" />
          <Text style={styles.loaderBrand}>
            Stash<Text style={{ color: '#10B981' }}>Book</Text>
          </Text>
          <Text style={styles.loaderSub}>Connecting to secure workspace...</Text>
        </View>
      )}

      {/* Connection Error Screen */}
      {errorOccurred && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorEmoji}>📡</Text>
          <Text style={styles.errorTitle}>Unable to Connect</Text>
          <Text style={styles.errorMessage}>
            Please check your internet connection and try again.
          </Text>
          <Text style={styles.errorTarget}>{activeUrl}</Text>

          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => {
                setErrorOccurred(false);
                setLoading(true);
                webViewRef.current?.reload();
              }}
            >
              <Text style={styles.btnTextPrimary}>🔄 Retry</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btn, styles.btnSecondary]}
              onPress={handleResetToProduction}
            >
              <Text style={styles.btnTextSecondary}>🌐 Reset to Production</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* URL Settings Modal */}
      <Modal
        visible={showConfigModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowConfigModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>StashBook Server URL</Text>
            <Text style={styles.modalDesc}>
              Connected to production: {PRODUCTION_URL}. You can specify a custom server URL if required:
            </Text>

            <TextInput
              style={styles.input}
              value={inputUrl}
              onChangeText={setInputUrl}
              placeholder="https://stashbook-app.vercel.app"
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.btn, styles.btnSecondary, { flex: 1, marginRight: 8 }]}
                onPress={() => setShowConfigModal(false)}
              >
                <Text style={styles.btnTextSecondary}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btn, styles.btnPrimary, { flex: 1, marginLeft: 8 }]}
                onPress={handleSaveUrl}
              >
                <Text style={styles.btnTextPrimary}>Connect</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0F19',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0,
  },
  webview: {
    flex: 1,
    backgroundColor: '#0B0F19',
  },
  floatingSettingsBtn: {
    position: 'absolute',
    bottom: 20,
    right: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 10,
    zIndex: 999,
  },
  floatingBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0B0F19',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  loaderBrand: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    marginTop: 16,
    letterSpacing: -0.5,
  },
  loaderSub: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 8,
  },
  errorContainer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0B0F19',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    zIndex: 20,
  },
  errorEmoji: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
  errorTarget: {
    color: '#38BDF8',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    marginBottom: 24,
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  btn: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: '#10B981',
  },
  btnTextPrimary: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  btnSecondary: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  btnTextSecondary: {
    color: '#E2E8F0',
    fontWeight: '600',
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  modalDesc: {
    color: '#94A3B8',
    fontSize: 13,
    marginBottom: 16,
    lineHeight: 18,
  },
  input: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#FFFFFF',
    fontSize: 14,
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
  },
  errorBackground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0B0F19',
  },
});
