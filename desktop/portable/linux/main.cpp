#include <gtk/gtk.h>
#include <webkit2/webkit2.h>
#include <filesystem>
#include <string>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <cstdint>

extern "C" int cxh_boot(const char*,const char*,const char*);
extern "C" int cxh_call(const char*,intptr_t,void*,void(*)(void*,const char*,intptr_t));
namespace fs=std::filesystem;
static WebKitWebView* panel;
static GtkApplication* app;
static GThreadPool* queue;
static std::string scripts,folder;
static constexpr auto scheduled=R"({"id":0,"action":"scheduled"})";
struct Job {
  std::string body,response;
  bool background;
};
static gboolean complete(gpointer data){
 auto job=static_cast<Job*>(data);
 if(panel && !job->background){
   if(job->response.empty()){
     webkit_web_view_load_html(panel,"<p>COXERHUB · Python runtime unavailable</p>",nullptr);
   }else{
     auto encoded=g_base64_encode(reinterpret_cast<const guchar*>(job->response.data()),job->response.size());
     std::string script=std::string("window.cxhReceive('")+encoded+"')";
     g_free(encoded);
     webkit_web_view_evaluate_javascript(panel,script.c_str(),-1,nullptr,nullptr,nullptr,nullptr,nullptr);
   }
 }else if(job->background && job->response.find("\"notify\": true")!=std::string::npos){
   auto note=g_notification_new("COXERHUB");
   g_notification_set_body(note,job->response.find("\"lang\": \"en\"")!=std::string::npos?
      "Check pending orders and low stock.":"Проверьте незавершённые заказы и остатки.");
   g_application_send_notification(G_APPLICATION(app),"checks",note);
   g_object_unref(note);
 }
 delete job;
 return G_SOURCE_REMOVE;
}
static void work(gpointer data,gpointer){
 auto job=static_cast<Job*>(data);
 if(cxh_boot(nullptr,scripts.c_str(),folder.c_str()))
   cxh_call(job->body.data(),job->body.size(),job,[](void* obj,const char* s,intptr_t n){
     static_cast<Job*>(obj)->response.assign(s,n);
   });
 g_main_context_invoke(nullptr,complete,job);
}
static void request(WebKitUserContentManager*, WebKitJavascriptResult* result,gpointer){
 auto value=webkit_javascript_result_get_js_value(result);
 if(!jsc_value_is_string(value))return;
 auto message=jsc_value_to_string(value);
 if(message && std::strlen(message)<=2097152)g_thread_pool_push(queue,new Job{message,{},false},nullptr);
 g_free(message);
}
static void activate(GtkApplication* current,gpointer){
 if(panel){
   gtk_window_present(gtk_application_get_active_window(current));
   return;
 }
 auto window=gtk_application_window_new(current);
 gtk_window_set_title(GTK_WINDOW(window),"COXERHUB");
 gtk_window_set_default_size(GTK_WINDOW(window),1200,800);
 gtk_window_set_icon_from_file(GTK_WINDOW(window),(scripts+"/brand.png").c_str(),nullptr);
 auto manager=webkit_user_content_manager_new();
 g_signal_connect(manager,"script-message-received::cxh",G_CALLBACK(request),nullptr);
 webkit_user_content_manager_register_script_message_handler(manager,"cxh");
 panel=WEBKIT_WEB_VIEW(webkit_web_view_new_with_user_content_manager(manager));
 g_object_unref(manager);
 auto settings=webkit_web_view_get_settings(panel);
 webkit_settings_set_allow_file_access_from_file_urls(settings,false);
 webkit_settings_set_allow_universal_access_from_file_urls(settings,false);
 g_signal_connect(panel,"decide-policy",G_CALLBACK(+[](WebKitWebView*,WebKitPolicyDecision* d,WebKitPolicyDecisionType type,gpointer)->gboolean{
   if(type==WEBKIT_POLICY_DECISION_TYPE_RESPONSE)return FALSE;
   auto nav=WEBKIT_NAVIGATION_POLICY_DECISION(d);
   auto action=webkit_navigation_policy_decision_get_navigation_action(nav);
   const char* url=webkit_uri_request_get_uri(webkit_navigation_action_get_request(action));
   if(type==WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && g_strcmp0(url,"about:blank")==0)return FALSE;
   webkit_policy_decision_ignore(d);return TRUE;
 }),nullptr);
 g_signal_connect(window,"destroy",G_CALLBACK(+[](GtkWidget*,gpointer){panel=nullptr;}),nullptr);
 gtk_container_add(GTK_CONTAINER(window),GTK_WIDGET(panel));
 char* html=nullptr;
 if(!g_file_get_contents((scripts+"/index.html").c_str(),&html,nullptr,nullptr))g_error("Missing COXERHUB resources");
 webkit_web_view_load_html(panel,html,nullptr);
 g_free(html);
 gtk_widget_show_all(window);
}
int main(int argc,char** argv){
 scripts=(fs::canonical("/proc/self/exe").parent_path()/"app").string();
 folder=(fs::path(g_get_user_data_dir())/"com.coxerhub.shop").string();
 if(g_mkdir_with_parents(folder.c_str(),0700)!=0)return 1;
 app=gtk_application_new("com.coxerhub.shop",G_APPLICATION_FLAGS_NONE);
 queue=g_thread_pool_new(work,nullptr,1,TRUE,nullptr);
 g_signal_connect(app,"activate",G_CALLBACK(activate),nullptr);
 g_timeout_add_seconds(900,+[](gpointer)->gboolean{
    if(panel)g_thread_pool_push(queue,new Job{scheduled,{},true},nullptr);
    return G_SOURCE_CONTINUE;
 },nullptr);
 int result=g_application_run(G_APPLICATION(app),argc,argv);
 g_thread_pool_free(queue,FALSE,TRUE);
 g_object_unref(app);
 return result;
}
